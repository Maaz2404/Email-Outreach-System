"use client";
import { useEffect, useState } from "react";
import { api, fmtDate, useData } from "@/components/api";
import { Badge, ErrorBar } from "@/components/ui";

interface Entry {
  emailId: number; mailboxId: number; leadTab: string; leadOrg: string; leadName: string; toAddr: string;
  subject: string; sentAt: string; ageDays: number; lastChance: boolean; fit: string; rank: number | null;
}
interface MailboxLineup {
  mailboxId: number; email: string; status: string; dailyLimit: number; followupShare: number;
  sentToday: number; followupsSentToday: number; pending: number; cut: number; entries: Entry[];
}
interface Followup {
  id: number; parent_email_id: number; lead_org: string; lead_name: string; to_addr: string; subject: string; body: string;
  status: string; scheduled_at: string | null; sent_at: string | null; last_error: string | null; prepared: number;
  mailbox_email: string | null; parent_sent_at: string | null; deferrals: number;
}
interface Settings { prompt: string; windowStart: string; windowEnd: string }
interface Data { settings: Settings; mailboxes: MailboxLineup[]; removed: Entry[]; review: Followup[] }

type View = "lineup" | "review" | "sent" | "removed" | "prompt";
type Act = (fn: () => Promise<unknown>) => Promise<void>;

export default function FollowupsPage() {
  const [poll, setPoll] = useState<number | false>(false);
  const { data, error, reload } = useData<Data>("/api/followups", poll);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("lineup");
  const [busy, setBusy] = useState(false);

  const review = data?.review ?? [];
  const toReview = review.filter((f) => f.status === "generating" || f.status === "draft");
  const waiting = review.filter((f) => f.status === "scheduled" || f.status === "sending");
  const sent = review.filter((f) => ["sent", "bounced", "failed"].includes(f.status));

  useEffect(() => {
    setPoll(review.some((f) => f.status === "generating" || f.status === "sending") ? 4000 : false);
  }, [review]);

  const act: Act = async (fn) => {
    setBusy(true);
    try {
      await fn();
      setErr(null);
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div><ErrorBar error={error} />Loading…</div>;
  const w = data.settings;

  return (
    <div>
      <div className="row between">
        <h1>Follow-ups</h1>
        <div className="row">
          <span className="muted small-text">Drafted daily at 10:00 PKT · sent {w.windowStart}–{w.windowEnd} PKT</span>
          <button disabled={busy} onClick={() => act(() => api("/api/followups/prepare", { body: {} }))}>Prepare now</button>
        </div>
      </div>
      <ErrorBar error={error || err} onClose={() => setErr(null)} />

      <div className="tabs">
        <button className={view === "lineup" ? "active" : ""} onClick={() => setView("lineup")}>Line-up ({data.mailboxes.reduce((n, m) => n + m.entries.length, 0)})</button>
        <button className={view === "review" ? "active" : ""} onClick={() => setView("review")}>To review ({toReview.length}) · Confirmed ({waiting.length})</button>
        <button className={view === "sent" ? "active" : ""} onClick={() => setView("sent")}>Sent, last 7 days ({sent.length})</button>
        <button className={view === "removed" ? "active" : ""} onClick={() => setView("removed")}>Removed ({data.removed.length})</button>
        <button className={view === "prompt" ? "active" : ""} onClick={() => setView("prompt")}>Follow-up prompt</button>
      </div>

      {view === "lineup" && (
        <>
          <p className="muted small-text">
            First emails 3–7 days old with no reply, sorted by Fit, then oldest. Entries above the line are drafted at the next preparation.
            Suppressed addresses and Leads with email_reply ticked never appear.
          </p>
          {data.mailboxes.map((m) => <LineupTable key={m.mailboxId} m={m} act={act} busy={busy} />)}
          {data.mailboxes.length === 0 && <p className="muted">No Mailboxes.</p>}
        </>
      )}

      {view === "review" && (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="muted small-text">Confirmed Follow-ups go out at random times in the sending window. Anything over a Mailbox's limit moves to the next day; unsent ones are cancelled when the first email turns 8 days old.</span>
            <span className="grow" />
            <button className="primary" disabled={busy || !toReview.some((f) => f.status === "draft" && f.body)}
              onClick={() => act(() => api("/api/followups/confirm", { body: { ids: "all" } }))}>Confirm all</button>
          </div>
          {toReview.map((f) => <FollowupCard key={f.id} f={f} act={act} />)}
          {toReview.length === 0 && <p className="muted">Nothing to review.</p>}
          {waiting.length > 0 && (
            <>
              <h2>Confirmed, waiting to send</h2>
              <table>
                <thead><tr><th>Lead</th><th>Mailbox</th><th>Send at</th><th>Message</th><th /></tr></thead>
                <tbody>
                  {waiting.map((f) => (
                    <tr key={f.id}>
                      <td>{f.lead_org}<div className="muted small-text">{f.lead_name} · {f.to_addr}</div></td>
                      <td className="small-text">{f.mailbox_email}</td>
                      <td className="small-text">{fmtDate(f.scheduled_at)}{f.deferrals > 0 && <div className="muted">moved by the daily limit ×{f.deferrals}</div>}</td>
                      <td className="small-text" style={{ whiteSpace: "pre-wrap", maxWidth: 520 }}>{f.body}</td>
                      <td>{f.status === "scheduled" && <button className="small" onClick={() => act(() => api(`/api/followups/${f.id}`, { body: { action: "unconfirm" } }))}>Back to review</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}

      {view === "sent" && (
        <table>
          <thead><tr><th>Lead</th><th>Mailbox</th><th>Sent</th><th>Status</th><th>Message</th></tr></thead>
          <tbody>
            {sent.map((f) => (
              <tr key={f.id}>
                <td>{f.lead_org}<div className="muted small-text">{f.lead_name} · {f.to_addr}</div></td>
                <td className="small-text">{f.mailbox_email}</td>
                <td className="small-text">{fmtDate(f.sent_at)}</td>
                <td><Badge value={f.status} />{!f.prepared && <div className="muted small-text">manual</div>}{f.last_error && <div className="small-text" style={{ color: "var(--bad)" }}>{f.last_error}</div>}</td>
                <td className="small-text" style={{ whiteSpace: "pre-wrap", maxWidth: 560 }}>{f.body}</td>
              </tr>
            ))}
            {sent.length === 0 && <tr><td colSpan={5} className="muted">None yet.</td></tr>}
          </tbody>
        </table>
      )}

      {view === "removed" && (
        <table>
          <thead><tr><th>Lead</th><th>Subject</th><th>Sent</th><th /></tr></thead>
          <tbody>
            {data.removed.map((e) => (
              <tr key={e.emailId}>
                <td>{e.leadOrg}<div className="muted small-text">{e.leadName} · {e.toAddr}</div></td>
                <td className="small-text">{e.subject}</td>
                <td className="small-text">{fmtDate(e.sentAt)} · {e.ageDays}d ago</td>
                <td><button className="small" onClick={() => act(() => api(`/api/followups/lineup/${e.emailId}`, { body: { action: "restore" } }))}>Put back in the Line-up</button></td>
              </tr>
            ))}
            {data.removed.length === 0 && <tr><td colSpan={4} className="muted">Nothing removed in the last 8 days.</td></tr>}
          </tbody>
        </table>
      )}

      {view === "prompt" && <PromptEditor settings={w} act={act} />}
    </div>
  );
}

function LineupTable({ m, act, busy }: { m: MailboxLineup; act: Act; busy: boolean }) {
  const move = (e: Entry, action: "up" | "down" | "remove") => act(() => api(`/api/followups/lineup/${e.emailId}`, { body: { action } }));
  const manual = m.entries.some((e) => e.rank !== null);
  return (
    <div className="panel">
      <div className="row between">
        <div>
          <strong>{m.email}</strong> {m.status !== "ok" && <Badge value={m.status} />}
          <div className="muted small-text">
            Today: {m.sentToday}/{m.dailyLimit} sent ({m.followupsSentToday}/{m.followupShare} Follow-ups) · {m.pending} drafted or confirmed · next preparation drafts {Math.min(m.cut, m.entries.length)}
          </div>
        </div>
        <div className="row">
          {manual && <button className="small" disabled={busy} onClick={() => act(() => api("/api/followups/reset", { body: { mailboxId: m.mailboxId } }))}>Reset order</button>}
          <button className="small" disabled={busy || m.cut === 0 || m.entries.length === 0}
            onClick={() => act(() => api("/api/followups/prepare", { body: { mailboxId: m.mailboxId } }))}>Prepare now</button>
        </div>
      </div>
      {m.entries.length === 0 ? (
        <p className="muted small-text">No first emails waiting for a Follow-up.</p>
      ) : (
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>#</th><th>Lead</th><th>Fit</th><th>Subject</th><th>Sent</th><th /></tr></thead>
          <tbody>
            {m.entries.map((e, i) => (
              <tr key={e.emailId} style={i === m.cut && m.cut > 0 ? { borderTop: "2px dashed var(--accent)" } : undefined}>
                <td className="small-text muted">{i + 1}</td>
                <td>{e.leadOrg}<div className="muted small-text">{e.leadName} · {e.toAddr} · {e.leadTab}</div></td>
                <td><span className={`badge ${fitClass(e.fit)}`}>{e.fit || "?"}</span></td>
                <td className="small-text">{e.subject}</td>
                <td className="small-text">{e.ageDays}d ago{e.lastChance && <> <span className="badge warn">day 7, last chance</span></>}</td>
                <td className="row">
                  <button className="small" disabled={busy || i === 0} aria-label="Move up" onClick={() => move(e, "up")}>↑</button>
                  <button className="small" disabled={busy || i === m.entries.length - 1} aria-label="Move down" onClick={() => move(e, "down")}>↓</button>
                  <button className="small danger" disabled={busy} onClick={() => confirm(`Never follow up ${e.leadName || e.toAddr}?`) && move(e, "remove")}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {m.cut === 0 && m.entries.length > 0 && <p className="muted small-text">This Mailbox's Follow-up share is used up for today; these wait for tomorrow.</p>}
    </div>
  );
}

function fitClass(fit: string): string {
  const f = fit.trim().toLowerCase();
  return f === "hot" ? "bad" : f === "warm" ? "warn" : f === "cold" ? "info" : "muted";
}

function FollowupCard({ f, act }: { f: Followup; act: Act }) {
  const [body, setBody] = useState(f.body);
  useEffect(() => setBody(f.body), [f.body]);
  const dirty = body !== f.body;
  const head = (
    <div>
      <strong>{f.lead_org}</strong> <span className="muted">· {f.lead_name} · {f.to_addr} · from {f.mailbox_email}</span>
      <div className="meta">{f.subject} · first email sent {fmtDate(f.parent_sent_at)}</div>
    </div>
  );
  if (f.status === "generating") return <div className="email-card"><div className="row between">{head}<Badge value="generating" /></div></div>;
  return (
    <div className="email-card">
      <div className="row between">
        {head}
        <div className="row">
          {dirty && <button className="small" onClick={() => act(() => api(`/api/emails/${f.id}`, { method: "PATCH", body: { body } }))}>Save edits</button>}
          {f.prepared === 1 && <button className="small" onClick={() => act(() => api(`/api/followups/${f.id}`, { body: { action: "regenerate" } }))}>Regenerate</button>}
          <button className="small primary" disabled={!body.trim()}
            onClick={() => act(async () => { if (dirty) await api(`/api/emails/${f.id}`, { method: "PATCH", body: { body } }); await api("/api/followups/confirm", { body: { ids: [f.id] } }); })}>Confirm</button>
          <button className="small" title="Back to the Line-up" onClick={() => act(() => api(`/api/emails/${f.id}`, { method: "DELETE" }))}>Discard</button>
          <button className="small danger" onClick={() => confirm("Never follow up this Lead?") && act(() => api(`/api/followups/lineup/${f.parent_email_id}`, { body: { action: "remove" } }))}>Remove</button>
        </div>
      </div>
      {f.last_error && <div className="error-bar" style={{ marginTop: 8 }}>{f.last_error}</div>}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 120, marginTop: 8 }} />
    </div>
  );
}

function PromptEditor({ settings, act }: { settings: Settings; act: Act }) {
  const [s, setS] = useState(settings);
  useEffect(() => setS(settings), [settings]);
  const dirty = s.prompt !== settings.prompt || s.windowStart !== settings.windowStart || s.windowEnd !== settings.windowEnd;
  return (
    <div className="panel">
      <label>Follow-up prompt (the LLM sees only this and the original email)</label>
      <textarea value={s.prompt} onChange={(e) => setS({ ...s, prompt: e.target.value })} style={{ minHeight: 200 }} />
      <p className="muted small-text">Fixed rules always apply underneath: no invented results, clients, numbers or case studies, and no facts that aren't in the original email.</p>
      <div className="row">
        <div><label>Sending window start (PKT)</label><input value={s.windowStart} onChange={(e) => setS({ ...s, windowStart: e.target.value })} style={{ width: 90 }} placeholder="13:00" /></div>
        <div><label>Sending window end (PKT)</label><input value={s.windowEnd} onChange={(e) => setS({ ...s, windowEnd: e.target.value })} style={{ width: 90 }} placeholder="22:00" /></div>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={!dirty} onClick={() => act(() => api("/api/followups", { method: "PATCH", body: s }))}>Save</button>
        {dirty && <button onClick={() => setS(settings)}>Undo changes</button>}
      </div>
    </div>
  );
}
