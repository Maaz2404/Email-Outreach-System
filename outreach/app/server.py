"""Makeshift outbox: edit drafts, confirm them into a send queue, and auto-send the queue
at equal intervals across a chosen number of hours, via the Hostinger Mail API.

Run:  python outreach/app/server.py     then open http://127.0.0.1:8765
Token: HOSTINGER_MAIL_TOKEN env var, else the .token file next to this script.

Flow: Drafts --(Confirm)--> Queue --(Schedule: start time + hours)--> sent automatically --> Sent log.
- An item is removed from the queue only after Hostinger accepts it.
- A failed send stays in the queue marked "failed" (not retried) so you can fix it or move it back.
- The server must keep running (and the PC awake) for scheduled sends to go out.
"""
import json
import os
import re
import sys
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))

DRAFTS = HERE / "drafts.json"
QUEUE = HERE / "queue.json"
SENT_LOG = HERE / "sent_log.json"
QUEUE_STATE = HERE / "queue_state.json"
MAILBOX_ID = os.environ.get("HOSTINGER_MAILBOX_ID", "AC09c406702bbdaeea0a0c49da5dc1")
SEND_URL = f"https://api.mail.hostinger.com/api/v1/mailboxes/{MAILBOX_ID}/send"
DISPLAY_NAME = "Maaz Ahmad"
PORT = 8765
TICK_SECONDS = 15

_tok_file = HERE / ".token"
if not os.environ.get("HOSTINGER_MAIL_TOKEN") and _tok_file.exists():
    os.environ["HOSTINGER_MAIL_TOKEN"] = _tok_file.read_text(encoding="utf-8").strip()

LOCK = threading.RLock()


def now():
    return datetime.now(timezone.utc)


def load(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def seed():
    if DRAFTS.exists():
        return
    import gulf_batch1_drafts as batch
    save(DRAFTS, [
        {"id": f"d{i+1}", "org": lead[4], "to": lead[0], "subject": lead[1], "body": batch.build_body(lead)}
        for i, lead in enumerate(batch.LEADS)
    ])


_LINK = re.compile(r"\[([^\]\n]+)\]\((https?://[^\s)]+)\)")


def render_parts(body):
    """Draft bodies may contain [label](https://url). Returns (plain_text, html).

    Plain part: "label (url)". HTML part: paragraphs with a real <a href>. A body with no
    links still gets both parts, so every email is a normal multipart/alternative message.
    """
    plain = _LINK.sub(lambda m: f"{m.group(1)} ({m.group(2)})", body)

    def esc(s):
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    def para(p):
        out, last = [], 0
        for m in _LINK.finditer(p):
            out.append(esc(p[last:m.start()]))
            out.append(f'<a href="{esc(m.group(2)).replace(chr(34), "%22")}">{esc(m.group(1))}</a>')
            last = m.end()
        out.append(esc(p[last:]))
        return "<p style=\"margin:0 0 1em 0\">" + "".join(out).replace("\n", "<br>") + "</p>"

    html = "".join(para(p) for p in body.strip().split("\n\n"))
    return plain, html


def mail_send(to, subject, body):
    token = os.environ.get("HOSTINGER_MAIL_TOKEN")
    if not token:
        raise RuntimeError("HOSTINGER_MAIL_TOKEN is not set on the server.")
    plain, html = render_parts(body)
    payload = json.dumps({"to": [to], "subject": subject, "text": plain, "html": html,
                          "displayName": DISPLAY_NAME}).encode()
    req = urllib.request.Request(SEND_URL, data=payload, method="POST", headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json",
        "Accept": "application/json", "User-Agent": "draft-outbox/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Hostinger returned {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")


def log_sent(item, to, subject, body, via):
    log = load(SENT_LOG, [])
    log.append({"org": item.get("org", ""), "to": to, "subject": subject, "body": body,
                "sent_at": now().isoformat(), "via": via})
    save(SENT_LOG, log)


def schedule_queue(start_iso, hours):
    """Spread every pending/failed queue item evenly from start over `hours`: start, start+gap, ..."""
    start = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    queue = load(QUEUE, [])
    todo = [q for q in queue if q.get("status") != "sending"]
    if not todo:
        raise ValueError("queue is empty")
    gap = timedelta(hours=float(hours)) / len(todo)
    for i, q in enumerate(todo):
        q["scheduled_at"] = (start + gap * i).isoformat()
        q["status"] = "scheduled"
        q.pop("error", None)
    save(QUEUE, queue)
    save(QUEUE_STATE, {"paused": False, "start": start.isoformat(), "hours": float(hours),
                       "gap_minutes": round(gap.total_seconds() / 60, 1)})


def scheduler_loop():
    while True:
        try:
            tick()
        except Exception as e:  # keep the loop alive
            print("scheduler error:", e)
        threading.Event().wait(TICK_SECONDS)


def tick():
    with LOCK:
        if load(QUEUE_STATE, {}).get("paused"):
            return
        queue = load(QUEUE, [])
        due = next((q for q in queue if q.get("status") == "scheduled"
                    and datetime.fromisoformat(q["scheduled_at"]) <= now()), None)
        if not due:
            return
        due["status"] = "sending"
        save(QUEUE, queue)
    # send outside the lock; one email per tick keeps the spacing honest
    try:
        mail_send(due["to"], due["subject"], due["body"])
        ok, err = True, None
    except Exception as e:
        ok, err = False, str(e)
    with LOCK:
        queue = load(QUEUE, [])
        for q in queue:
            if q["id"] == due["id"]:
                if ok:
                    queue.remove(q)
                    log_sent(q, q["to"], q["subject"], q["body"], "queue")
                else:
                    q["status"], q["error"] = "failed", err
                break
        save(QUEUE, queue)
    print(("sent " if ok else "FAILED ") + due["to"] + ("" if ok else f": {err}"))


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path == "/":
            data = (HERE / "index.html").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        elif self.path == "/api/state":
            with LOCK:
                self._json(200, {
                    "drafts": load(DRAFTS, []), "queue": load(QUEUE, []),
                    "queue_state": load(QUEUE_STATE, {}),
                    "sent": list(reversed(load(SENT_LOG, [])))[:50],
                    "sent_total": len(load(SENT_LOG, [])),
                    "token_set": bool(os.environ.get("HOSTINGER_MAIL_TOKEN")),
                    "server_time": now().isoformat()})
        else:
            self._json(404, {"error": "not found"})

    def do_PUT(self):
        parts = self.path.strip("/").split("/")
        if len(parts) == 3 and parts[:2] == ["api", "drafts"]:
            b = self._body()
            with LOCK:
                drafts = load(DRAFTS, [])
                for d in drafts:
                    if d["id"] == parts[2]:
                        for k in ("to", "subject", "body"):
                            if k in b:
                                d[k] = str(b[k])
                        save(DRAFTS, drafts)
                        return self._json(200, d)
        self._json(404, {"error": "not found"})

    def do_POST(self):
        parts = self.path.strip("/").split("/")
        b = self._body()

        # --- drafts: confirm into queue, send now, or test ---
        if len(parts) == 4 and parts[:2] == ["api", "drafts"]:
            action = parts[3]
            with LOCK:
                drafts = load(DRAFTS, [])
                d = next((x for x in drafts if x["id"] == parts[2]), None)
                if not d:
                    return self._json(404, {"error": "draft not found"})
                # use the editor's current values so unsaved edits are kept
                for k in ("to", "subject", "body"):
                    if k in b:
                        d[k] = str(b[k])
                if action == "confirm":
                    if "@" not in d["to"]:
                        return self._json(400, {"error": "invalid recipient"})
                    drafts.remove(d)
                    save(DRAFTS, drafts)
                    queue = load(QUEUE, [])
                    queue.append({**d, "status": "unscheduled", "confirmed_at": now().isoformat()})
                    save(QUEUE, queue)
                    return self._json(200, {"ok": True})
                save(DRAFTS, drafts)
            if action == "test":
                to = (b.get("test_to") or "").strip()
                if "@" not in to:
                    return self._json(400, {"error": "enter a test address first"})
                try:
                    mail_send(to, "[TEST] " + d["subject"], d["body"])
                except Exception as e:
                    return self._json(502, {"error": str(e)})
                return self._json(200, {"ok": True})
            if action == "send":
                try:
                    mail_send(d["to"], d["subject"], d["body"])
                except Exception as e:
                    return self._json(502, {"error": str(e)})
                with LOCK:
                    save(DRAFTS, [x for x in load(DRAFTS, []) if x["id"] != d["id"]])
                    log_sent(d, d["to"], d["subject"], d["body"], "manual")
                return self._json(200, {"ok": True})

        # --- queue: move an item back to drafts ---
        if len(parts) == 4 and parts[:2] == ["api", "queue"] and parts[3] == "unqueue":
            with LOCK:
                queue = load(QUEUE, [])
                q = next((x for x in queue if x["id"] == parts[2] and x.get("status") != "sending"), None)
                if not q:
                    return self._json(404, {"error": "not in queue (or sending right now)"})
                queue.remove(q)
                save(QUEUE, queue)
                drafts = load(DRAFTS, [])
                drafts.append({k: q[k] for k in ("id", "org", "to", "subject", "body")})
                save(DRAFTS, drafts)
            return self._json(200, {"ok": True})

        # --- queue: schedule / pause / resume ---
        if parts == ["api", "queue", "schedule"]:
            try:
                hours = float(b.get("hours", 0))
                if hours <= 0:
                    raise ValueError("hours must be more than 0")
                with LOCK:
                    schedule_queue(b.get("start") or now().isoformat(), hours)
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            return self._json(200, {"ok": True})
        if parts in (["api", "queue", "pause"], ["api", "queue", "resume"]):
            with LOCK:
                st = load(QUEUE_STATE, {})
                st["paused"] = parts[2] == "pause"
                save(QUEUE_STATE, st)
            return self._json(200, {"ok": True})

        self._json(404, {"error": "not found"})


if __name__ == "__main__":
    seed()
    threading.Thread(target=scheduler_loop, daemon=True).start()
    print(f"Outbox on http://127.0.0.1:{PORT}  (token set: {bool(os.environ.get('HOSTINGER_MAIL_TOKEN'))})")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
