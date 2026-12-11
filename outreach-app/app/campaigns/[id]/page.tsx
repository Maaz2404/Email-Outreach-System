"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtDay, fmtTime, parseDate, plural, toLocalInput, useData, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { UsageLine, type MailboxUsage } from "@/components/cards";
import { Icon } from "@/components/icons";
import {
  Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, Modal, MoreMenu, PageHeader, promptDialog,
  Skeleton, SkeletonCards, Spinner, Stat, Tabs, toast,
} from "@/components/ui";

interface Campaign {
  id: number; name: string; method: "four_step" | "example"; personalisation: string; who_am_i: string; offer: string; cta: string;
  example_email: string; subject_guide: string; example_subject: string; model_emails: string[]; status: string; period_start: string | null; period_end: string | null;
}
interface Email {
  id: number; kind: "first" | "followup"; parent_email_id: number | null; lead_org: string; lead_name: string; to_addr: string;
  subject: string; body: string; status: string; scheduled_at: string | null; sent_at: string | null; last_error: string | null;
  mailbox_id: number | null; mailbox_email: string | null; replied: number; attempts: number; deferrals: number;
}
interface Detail { campaign: Campaign; mailboxIds: number[]; mailboxWeights: Record<number, number>; emails: Email[] }
interface Mailbox extends MailboxUsage { label: string; last_error: string | null; campaigns: { id: number; name: string }[] }

type View = "drafts" | "queue" | "sent" | "settings";
/** Runs an action under a pending key, reloads, and reports failure as a toast. */
type Act = (key: string, fn: () => Promise<unknown>, done?: string) => Promise<boolean>;

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const url = `/api/campaigns/${id}`;
  const router = useRouter();
  const [poll, setPoll] = useState<number | false>(false);
  const { data, error, reload, setData } = useData<Detail>(url, poll);
  const { data: mbData, reload: reloadMb } = useData<{ mailboxes: Mailbox[] }>("/api/mailboxes");
  const [view, setView] = useState<View | null>(null);
  const pend = usePending();

  const emails = useMemo(() => data?.emails ?? [], [data]);
  const drafts = emails.filter((e) => e.status === "draft" || e.status === "generating");
  const queue = emails.filter((e) => ["confirmed", "scheduled", "sending"].includes(e.status));
  const sent = emails.filter((e) => ["sent", "bounced", "failed"].includes(e.status));
  const replied = emails.filter((e) => e.kind === "first" && e.replied && ["sent", "bounced"].includes(e.status)).length;
  const firstsSent = emails.filter((e) => e.kind === "first" && e.status === "sent").length;

  useEffect(() => {
    const busy = emails.some((e) => e.status === "generating" || e.status === "sending") || data?.campaign.status === "running";
    setPoll(busy ? 5000 : false);
  }, [emails, data?.campaign.status]);
  useEffect(() => {
    if (view || !data) return;
    setView(drafts.length ? "drafts" : queue.length ? "queue" : sent.length ? "sent" : "settings");
  }, [data, view, drafts.length, queue.length, sent.length]);

  const act: Act = useCallback(async (key, fn, done) => {
    let ok = false;
    await pend.run(key, async () => {
      try {
        await fn();
        ok = true;
        if (done) toast.success(done);
        await reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
    return ok;
  }, [pend, reload]);

  if (!data) {
    return error ? <ErrorBar error={error} onRetry={() => void reload()} /> : (
      <div><Skeleton h={28} w={280} /><div className="mt-4 stats">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={80} r={10} />)}</div><SkeletonCards n={2} h={220} /></div>
    );
  }
  const c = data.campaign;

  async function copy() {
    const name = await promptDialog({ title: "Copy to a new campaign", label: "Name", initial: `${c.name} (copy)`, hint: "Copies the drafting brief and subjects. Mailboxes, period and emails aren’t copied.", confirmLabel: "Create copy" });
    if (!name) return;
    await pend.run("copy", async () => {
      try {
        const { id: nid } = await api<{ id: number }>("/api/campaigns", { body: { name, copyFrom: c.id } });
        toast.success(`Created “${name}”`);
        router.push(`/campaigns/${nid}`);
      } catch (e) { toast.error((e as Error).message); }
    });
  }
  async function archive() {
    const ok = await confirmDialog({ tone: "danger", title: `Archive “${c.name}”?`, confirmLabel: "Archive", body: "Its unsent first emails are cancelled. Follow-ups already confirmed still go out, and sent history stays." });
    if (ok) await act("state", () => api(`${url}/state`, { body: { action: "archive" } }), "Campaign archived");
  }

  return (
    <div>
      <Link href="/campaigns" className="crumb"><Icon name="chevronRight" size={12} style={{ transform: "rotate(180deg)" }} />Campaigns</Link>
      <PageHeader
        title={<span className="row" style={{ gap: 10 }}>{c.name}<Badge value={c.status} /></span>}
        subtitle={c.period_end ? <>Sending {fmtDate(c.period_start)} → {fmtDate(c.period_end)}</> : c.status === "setup" ? "Write the brief, add mailboxes, draft some leads, then schedule." : undefined}
        actions={<>
          {c.status === "running" && <Button icon="pause" pending={pend.is("state")} onClick={() => act("state", () => api(`${url}/state`, { body: { action: "pause" } }), "Campaign paused")}>Pause</Button>}
          {c.status === "paused" && <Button variant="primary" icon="play" pending={pend.is("state")} onClick={() => act("state", () => api(`${url}/state`, { body: { action: "resume" } }), "Campaign resumed")}>Resume</Button>}
          <MoreMenu items={[
            { label: "Copy to new campaign…", icon: "copy", onClick: () => void copy(), disabled: pend.is("copy") },
            ...(c.status !== "archived" ? ["sep" as const, { label: "Archive campaign…", icon: "archive" as const, danger: true, onClick: () => void archive() }] : []),
          ]} />
        </>} />
      <ErrorBar error={error} onRetry={() => void reload()} />

      <div className="stats">
        <Stat label="Drafts" value={drafts.length} hint={drafts.some((d) => d.status === "generating") ? <span className="row tight"><Spinner size={10} />writing…</span> : "to review"} />
        <Stat label="Queued" value={queue.length} hint="confirmed or scheduled" />
        <Stat label="Sent" value={sent.length} hint={sent.some((e) => e.status !== "sent") ? `${sent.filter((e) => e.status !== "sent").length} failed or bounced` : "delivered to the server"} />
        <Stat label="Replied" value={replied} tone={replied ? "good" : undefined} hint={firstsSent ? `${((replied / firstsSent) * 100).toFixed(1)}% reply rate` : "—"} />
      </div>

      <Tabs value={view ?? "drafts"} onChange={setView} items={[
        { key: "drafts", label: "Drafts", count: drafts.length },
        { key: "queue", label: "Queue", count: queue.length },
        { key: "sent", label: "Sent", count: sent.length },
        { key: "settings", label: "Brief & mailboxes" },
      ]} />

      {view === "drafts" && <DraftsView drafts={drafts} url={url} act={act} pend={pend} />}
      {view === "queue" && <QueueView queue={queue} url={url} act={act} pend={pend} onScheduled={() => void reload()} />}
      {view === "sent" && <SentList emails={sent} all={emails} act={act} pend={pend} />}
      <div hidden={view !== "settings"}>
        <div className="grid2">
          <BriefEditor campaign={c} onSaved={(d) => setData(d)} />
          <MailboxPicker campaignId={c.id} selected={data.mailboxIds} weights={data.mailboxWeights ?? {}} mailboxes={mbData?.mailboxes ?? null} disabled={c.status === "archived"} busy={pend.is("mailboxes")}
            onChange={(ids, mailboxWeights, done) => act("mailboxes", async () => { setData(await api<Detail>(url, { method: "PATCH", body: { mailboxIds: ids, mailboxWeights } })); await reloadMb(); }, done)}
            onReassign={(mid) => act(`reassign:${mid}`, () => api(`${url}/reassign`, { body: { mailboxId: mid } }), "Emails moved to the other mailboxes")}
            reassigning={(mid) => pend.is(`reassign:${mid}`)} />
        </div>
      </div>
    </div>
  );
}

// ---------- drafts: list + editor ----------

type Pend = ReturnType<typeof usePending>;
type Edit = { id: number; subject: string; body: string; baseSubject: string; baseBody: string };

function DraftsView({ drafts, url, act, pend }: { drafts: Email[]; url: string; act: Act; pend: Pend }) {
  const [sel, setSel] = useState<number | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const cur = drafts.find((d) => d.id === sel) ?? drafts[0] ?? null;
  const dirty = !!edit && edit.id === cur?.id && (edit.subject !== edit.baseSubject || edit.body !== edit.baseBody);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!cur) { setEdit(null); return; }
    setEdit((e) => {
      const fresh = { id: cur.id, subject: cur.subject, body: cur.body, baseSubject: cur.subject, baseBody: cur.body };
      if (!e || e.id !== cur.id) return fresh;
      const isDirty = e.subject !== e.baseSubject || e.body !== e.baseBody;
      return !isDirty && (e.baseSubject !== cur.subject || e.baseBody !== cur.body) ? fresh : e;
    });
  }, [cur?.id, cur?.subject, cur?.body]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveEdits(): Promise<boolean> {
    if (!dirty || !edit) return true;
    const ok = await act(`save:${edit.id}`, () => api(`/api/emails/${edit.id}`, { method: "PATCH", body: { subject: edit.subject, body: edit.body } }));
    if (ok) setEdit((e) => e && { ...e, baseSubject: e.subject, baseBody: e.body });
    return ok;
  }
  async function select(id: number) {
    if (id === cur?.id) return;
    if (dirty && !(await saveEdits())) return;
    if (dirty) toast.success("Edits saved");
    setSel(id);
  }
  const nextAfter = (id: number) => {
    const i = drafts.findIndex((d) => d.id === id);
    return drafts[i + 1]?.id ?? drafts[i - 1]?.id ?? null;
  };
  async function confirmCur() {
    if (!cur || !edit) return;
    const next = nextAfter(cur.id);
    const ok = await act(`confirm:${cur.id}`, async () => {
      if (dirty) await api(`/api/emails/${cur.id}`, { method: "PATCH", body: { subject: edit.subject, body: edit.body } });
      // A Follow-up is confirmed by the Follow-up module: it takes its time in the sending window there.
      if (cur.kind === "followup") await api("/api/followups/confirm", { body: { ids: [cur.id], day: "today" } });
      else await api(`${url}/confirm`, { body: { ids: [cur.id] } });
    }, cur.kind === "followup" ? `Confirmed · ${cur.lead_org} · follow-up scheduled` : `Confirmed · ${cur.lead_org}`);
    if (ok) setSel(next);
  }
  async function discardCur() {
    if (!cur) return;
    const next = nextAfter(cur.id);
    if (await act(`discard:${cur.id}`, () => api(`/api/emails/${cur.id}`, { method: "DELETE" }), "Draft discarded")) setSel(next);
  }
  async function regenerate() {
    if (!cur) return;
    if (dirty && !(await confirmDialog({ title: "Regenerate this draft?", body: "Your unsaved edits to this draft will be replaced by a new AI draft.", confirmLabel: "Regenerate" }))) return;
    setEdit(null);
    await act(`regen:${cur.id}`, () => api(`/api/emails/${cur.id}/regenerate`, { body: {} }), "Regenerating…");
  }
  async function confirmAll() {
    if (!(await saveEdits())) return;
    const ready = drafts.filter((d) => d.status === "draft" && d.body);
    const firsts = ready.filter((d) => d.kind === "first").map((d) => d.id);
    const followups = ready.filter((d) => d.kind === "followup").map((d) => d.id);
    await act("confirmAll", async () => {
      if (firsts.length) await api(`${url}/confirm`, { body: { ids: firsts } });
      // Follow-ups are confirmed into the Follow-up module's sending window, first emails wait for Schedule.
      if (followups.length) await api("/api/followups/confirm", { body: { ids: followups, day: "today" } });
    }, `${plural(ready.length, "draft")} confirmed`);
  }
  async function discardAll() {
    const ok = await confirmDialog({ tone: "danger", title: `Discard all ${plural(drafts.length, "draft")}?`, body: "Every draft in this campaign is deleted, including ones still being written. Confirmed and scheduled emails aren’t touched. This can’t be undone.", confirmLabel: "Discard all" });
    if (ok) await act("discardAll", () => api(`${url}/drafts`, { method: "DELETE" }), "All drafts discarded");
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void confirmCur(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void saveEdits().then((ok) => ok && dirty && toast.success("Edits saved")); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = drafts.findIndex((d) => d.id === cur?.id);
      const inList = !!(e.target as HTMLElement).closest?.(".list");
      if (e.key === "j" || (inList && e.key === "ArrowDown")) { const n = drafts[i + 1]; if (n) { e.preventDefault(); void select(n.id); } }
      if (e.key === "k" || (inList && e.key === "ArrowUp")) { const n = drafts[i - 1]; if (n) { e.preventDefault(); void select(n.id); } }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (drafts.length === 0) {
    return <div className="card"><EmptyState icon="sparkle" title="No drafts to review" action={<Link className="btn" href="/leads">Go to Leads</Link>}>
      Select leads on the Leads page and choose <strong>Draft into campaign</strong>. The AI writes one email per lead using this campaign’s brief.
    </EmptyState></div>;
  }
  const ready = drafts.filter((d) => d.status === "draft" && d.body).length;
  const busyCur = cur && (pend.is(`confirm:${cur.id}`) || pend.is(`discard:${cur.id}`) || pend.is(`regen:${cur.id}`));

  return (
    <>
      <div className="toolbar">
        <span className="text-2">{plural(drafts.length, "draft")} · {ready} ready</span>
        <span className="muted small-text">
          <span className="kbd">J</span>/<span className="kbd">K</span> move · <span className="kbd">Ctrl</span>+<span className="kbd">Enter</span> confirm
        </span>
        <span className="grow" />
        <Button variant="danger" icon="trash" pending={pend.is("discardAll")} onClick={discardAll}>Discard all</Button>
        <Button variant="primary" icon="check" pending={pend.is("confirmAll")} disabled={!ready} onClick={confirmAll}>Confirm all {ready ? `(${ready})` : ""}</Button>
      </div>
      <div className="split">
        <div className="card list" role="listbox" aria-label="Drafts">
          {drafts.map((d) => (
            <button key={d.id} role="option" aria-selected={d.id === cur?.id} className={`list-item ${d.id === cur?.id ? "on" : ""}`} onClick={() => void select(d.id)}>
              <Avatar name={d.lead_org || d.to_addr} size={28} />
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="row between" style={{ flexWrap: "nowrap" }}>
                  <span className="li-title truncate">{d.lead_org || d.to_addr}</span>
                  {d.status === "generating" ? <Spinner size={12} /> : d.last_error ? <Icon name="alert" size={14} style={{ color: "var(--bad)" }} /> : null}
                </span>
                <span className="li-sub truncate" style={{ display: "block" }}>{d.status === "generating" ? "Writing…" : d.subject || "(no subject)"}</span>
              </span>
            </button>
          ))}
        </div>
        {cur && (
          <div className="card editor-card" aria-busy={busyCur || undefined}>
            <div className="card-head">
              <div className="row tight" style={{ minWidth: 0 }}>
                <Avatar name={cur.lead_org || cur.to_addr} size={32} />
                <div style={{ minWidth: 0 }}>
                  <div className="cell-strong truncate">{cur.lead_org}{cur.kind === "followup" && <> <Badge value="followup" /></>}</div>
                  <div className="editor-meta"><span>{cur.lead_name}</span><span className="mono">{cur.to_addr}</span></div>
                </div>
              </div>
              {dirty && <span className="pill warn"><span className="dot" />Unsaved</span>}
            </div>
            {cur.status === "generating" || !edit || edit.id !== cur.id ? (
              <div className="card-body stack">
                <div className="row muted"><Spinner />The AI is writing this draft…</div>
                <Skeleton h={18} w="60%" /><Skeleton h={12} /><Skeleton h={12} w="92%" /><Skeleton h={12} w="85%" /><Skeleton h={12} w="40%" />
              </div>
            ) : (
              <>
                <div className="card-body" style={{ paddingTop: 6 }}>
                  {cur.last_error && <ErrorBar error={cur.last_error} />}
                  <input className="subject w-full" value={edit.subject} placeholder="Subject" aria-label="Subject"
                    onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
                  <div style={{ height: 1, background: "var(--border)", margin: "4px 0 12px" }} />
                  <textarea ref={bodyRef} className="body" value={edit.body} aria-label="Email body" onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                </div>
                <div className="modal-foot" style={{ justifyContent: "space-between" }}>
                  <div className="row">
                    {cur.kind === "first" && <Button size="sm" icon="refresh" pending={pend.is(`regen:${cur.id}`)} disabled={!!busyCur} onClick={regenerate}>Regenerate</Button>}
                    <Button size="sm" variant="danger" icon="trash" pending={pend.is(`discard:${cur.id}`)} disabled={!!busyCur} onClick={discardCur}>Discard</Button>
                  </div>
                  <div className="row">
                    {dirty && <Button size="sm" pending={pend.is(`save:${cur.id}`)} onClick={() => void saveEdits().then((ok) => ok && toast.success("Edits saved"))}>Save</Button>}
                    <Button size="sm" variant="primary" icon="check" pending={pend.is(`confirm:${cur.id}`)} disabled={!edit.body.trim() || !edit.subject.trim() || !!busyCur} onClick={confirmCur}>Confirm & next</Button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ---------- queue ----------

function QueueView({ queue, url, act, pend, onScheduled }: { queue: Email[]; url: string; act: Act; pend: Pend; onScheduled: () => void }) {
  // Schedule sending only times first emails; a Follow-up already got its time from the Follow-up module.
  const waiting = queue.filter((e) => e.kind === "first" && e.status === "confirmed").length;
  const scheduled = queue.filter((e) => e.kind === "first" && e.status !== "confirmed").length;
  const groups = useMemo(() => {
    const sorted = [...queue].sort((a, b) => (a.scheduled_at ?? "~").localeCompare(b.scheduled_at ?? "~"));
    const g: { day: string; items: Email[] }[] = [];
    for (const e of sorted) {
      const d = parseDate(e.scheduled_at);
      const day = d ? fmtDay(d) : "Not scheduled yet";
      if (g.at(-1)?.day !== day) g.push({ day, items: [] });
      g.at(-1)!.items.push(e);
    }
    return g;
  }, [queue]);
  return (
    <>
      <Scheduler campaignUrl={url} waiting={waiting} scheduled={scheduled} onScheduled={onScheduled} />
      {queue.length === 0 ? (
        <div className="card"><EmptyState icon="clock" title="Nothing queued">Confirm drafts and they wait here until you schedule them.</EmptyState></div>
      ) : groups.map((g) => (
        <div key={g.day} className="day-group">
          <div className="day-label">{g.day} <span className="muted" style={{ fontWeight: 500 }}>· {g.items.length}</span></div>
          <div className="card">
            {g.items.map((e) => (
              <div key={e.id} className="timeline-row">
                <span className="t">{e.scheduled_at ? fmtTime(e.scheduled_at) : "—"}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="row tight" style={{ flexWrap: "nowrap" }}>
                    <strong className="truncate">{e.lead_org}</strong>
                    <span className="muted small-text truncate">· {e.lead_name}</span>
                    {e.kind === "followup" && <Badge value="followup" />}
                  </div>
                  <div className="cell-sub truncate">{e.subject}</div>
                  {(e.deferrals > 0 || e.attempts > 0) && (
                    <div className="small-text" style={{ color: "var(--warn)" }}>
                      {e.deferrals > 0 && `Moved by the hard cap ×${e.deferrals}. `}{e.attempts > 0 && `Retry ${e.attempts}: ${e.last_error}`}
                    </div>
                  )}
                </div>
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  {e.mailbox_email && <span title={e.mailbox_email}><Avatar name={e.mailbox_email} size={22} round /></span>}
                  <Badge value={e.status} />
                  {e.kind === "first" && e.status !== "sending" && (
                    <Button size="sm" variant="ghost" icon="undo" title="Back to drafts" aria-label="Back to drafts" pending={pend.is(`unconfirm:${e.id}`)}
                      onClick={() => act(`unconfirm:${e.id}`, () => api(`/api/emails/${e.id}/unconfirm`, { body: {} }), "Moved back to drafts")} />
                  )}
                  {e.kind === "followup" && e.status === "scheduled" && (
                    <Button size="sm" variant="ghost" icon="undo" title="Back to review" aria-label="Back to review" pending={pend.is(`unconfirm:${e.id}`)}
                      onClick={() => act(`unconfirm:${e.id}`, () => api(`/api/followups/${e.id}`, { body: { action: "unconfirm" } }), "Moved back to review")} />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

type Warning = { email: string; perDay: number; limit: number; others: number; hardCap: number | null };

function Scheduler({ campaignUrl, waiting, scheduled, onScheduled }: { campaignUrl: string; waiting: number; scheduled: number; onScheduled: () => void }) {
  const now = useMemo(() => new Date(), []);
  const [start, setStart] = useState(toLocalInput(new Date(now.getTime() + 5 * 60_000)));
  const [end, setEnd] = useState(toLocalInput(new Date(now.getTime() + 4 * 3600_000)));
  const [also, setAlso] = useState(false);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const s = new Date(start).getTime(), e = new Date(end).getTime();
  const count = waiting + (also ? scheduled : 0);
  const invalid = isNaN(s) || isNaN(e) ? "Pick both times." : e <= s ? "The end must be after the start." : e < Date.now() ? "The end is in the past." : null;

  async function go(force: boolean) {
    if (invalid || busy || count === 0) return;
    setBusy(true);
    setModalErr(null);
    try {
      const r = await api<{ applied: boolean; warnings: Warning[]; count: number; status?: string }>(`${campaignUrl}/schedule`, { body: { start: new Date(start).toISOString(), end: new Date(end).toISOString(), force, includeScheduled: also } });
      if (!r.applied) { setWarnings(r.warnings); return; }
      setWarnings(null);
      toast.success(`${plural(r.count, "email")} scheduled · ${r.status === "paused" ? "campaign is still paused" : "campaign is live"}`);
      onScheduled();
    } catch (err) {
      if (force) setModalErr((err as Error).message); else toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card-pad mb-3">
      <div className="row between mb-3">
        <div><h3>Schedule sending</h3><div className="card-sub">Emails go out at random times between these two moments. Only emails still waiting for a time are moved; ones already scheduled keep theirs.</div></div>
      </div>
      <div className="scheduler">
        <Field label="From" htmlFor="sch-s"><input id="sch-s" type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} /></Field>
        <Field label="Until" htmlFor="sch-e"><input id="sch-e" type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} /></Field>
        <Button variant="primary" icon="send" pending={busy && !warnings} disabled={count === 0 || !!invalid} onClick={() => go(false)}>Schedule {count ? plural(count, "email") : ""}</Button>
        <span className="muted small-text" style={{ paddingBottom: 8 }}>Times in {tz}</span>
      </div>
      {scheduled > 0 && (
        <label className="check-label mt-3">
          <input type="checkbox" checked={also} onChange={(ev) => setAlso(ev.target.checked)} />
          Also give new times to the {plural(scheduled, "email")} that {scheduled === 1 ? "is" : "are"} already scheduled
        </label>
      )}
      {waiting === 0 && scheduled > 0 && !also && <div className="muted small-text mt-2">Every queued email already has a time. Tick the box above to move them.</div>}
      {invalid && count > 0 && <div className="small-text mt-2" style={{ color: "var(--warn)" }}>{invalid}</div>}
      {warnings && (
        <Modal title="High daily volume" onClose={() => setWarnings(null)} busy={busy}
          footer={<><Button onClick={() => setWarnings(null)} disabled={busy}>Change the period</Button><Button variant="primary" pending={busy} onClick={() => go(true)}>Schedule anyway</Button></>}>
          <ErrorBar error={modalErr} />
          {warnings.map((w) => (
            <p key={w.email} className="dialog-text"><strong>{w.email}</strong> would need about <strong>{w.perDay}/day</strong>{w.others ? ` (including ${w.others} already scheduled on it)` : ""}, above its Daily limit of {w.limit}.{" "}
              {w.hardCap && w.perDay > w.hardCap
                ? <>Its Hard cap is {w.hardCap}, so anything past that moves to the following days and the campaign finishes after the period end.</>
                : <>{w.hardCap ? `Its Hard cap of ${w.hardCap} is above that` : "It has no Hard cap"}, so it will send that many. Extend the period or add mailboxes to stay under.</>}</p>
          ))}
        </Modal>
      )}
    </div>
  );
}

// ---------- sent ----------

function Thread({ e, depth, all, onFollowup, act, pend }: { e: Email; depth: number; all: Email[]; onFollowup: (e: Email) => void; act: Act; pend: Pend }) {
  const kids = all.filter((c) => c.parent_email_id === e.id && c.status !== "cancelled");
  return (
    <div className="thread">
      <div className="email-card">
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div className="row tight" style={{ minWidth: 0, flexWrap: "nowrap" }}>
            {depth === 0 ? <Avatar name={e.lead_org || e.to_addr} size={30} /> : <span className="empty-icon" style={{ width: 30, height: 30, margin: 0, borderRadius: 8 }}><Icon name="repeat" size={14} /></span>}
            <div style={{ minWidth: 0 }}>
              <div className="row tight">
                <strong className="truncate">{depth === 0 ? e.lead_org : "Follow-up"}</strong>
                {depth === 0 && <span className="muted small-text truncate">· {e.lead_name}</span>}
                <Badge value={e.status} />
                {e.replied && depth === 0 ? <Badge value="replied" /> : null}
              </div>
              <div className="meta">{e.mailbox_email} · {fmtDate(e.sent_at)}</div>
            </div>
          </div>
          <div className="row">
            {e.status === "sent" && depth === 0 && !kids.length && <Button size="sm" icon="repeat" onClick={() => onFollowup(e)}>Follow up</Button>}
            {e.status === "failed" && <Button size="sm" icon="refresh" pending={pend.is(`retry:${e.id}`)} onClick={() => act(`retry:${e.id}`, () => api(`/api/emails/${e.id}/retry`, { body: {} }), "Queued for another try")}>Retry</Button>}
          </div>
        </div>
        {e.last_error && e.status !== "sent" && <div className="small-text mt-2" style={{ color: "var(--bad)" }}>{e.last_error}</div>}
        <details className="mt-2"><summary>{e.subject}</summary><div className="email-body">{e.body}</div></details>
      </div>
      {kids.length > 0 && (
        <div className="thread-children">{kids.map((c) => <Thread key={c.id} e={c} depth={depth + 1} all={all} onFollowup={onFollowup} act={act} pend={pend} />)}</div>
      )}
    </div>
  );
}

function SentList({ emails, all, act, pend }: { emails: Email[]; all: Email[]; act: Act; pend: Pend }) {
  const [fu, setFu] = useState<Email | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const firsts = emails.filter((e) => e.kind === "first" || !emails.some((p) => p.id === e.parent_email_id))
    .sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
  const sending = fu ? pend.is(`fu:${fu.id}`) : false;

  async function send() {
    if (!fu || !text.trim()) return;
    setErr(null);
    await pend.run(`fu:${fu.id}`, async () => {
      try {
        await api(`/api/emails/${fu.id}/followup`, { body: { body: text } });
        toast.success(`Follow-up to ${fu.lead_name || fu.to_addr} queued`);
        setFu(null);
        await act("reload", async () => {});
      } catch (e) {
        setErr((e as Error).message);
      }
    });
  }

  if (emails.length === 0) return <div className="card"><EmptyState icon="send" title="Nothing sent yet">Sent emails and their follow-ups show up here as threads.</EmptyState></div>;
  return (
    <>
      {firsts.map((e) => <Thread key={e.id} e={e} depth={0} all={all} act={act} pend={pend} onFollowup={(x) => { setFu(x); setText(""); setErr(null); }} />)}
      {fu && (
        <Modal title={`Follow up with ${fu.lead_name || fu.to_addr}`} onClose={() => setFu(null)} wide busy={sending}
          footer={<><Button onClick={() => setFu(null)} disabled={sending}>Cancel</Button><Button variant="primary" icon="send" pending={sending} disabled={!text.trim()} onClick={send}>Send follow-up</Button></>}>
          <ErrorBar error={err} />
          <p className="muted small-text">Sent from {fu.mailbox_email} in the same thread, as soon as its limits allow. Ticks followup_sent on the sheet. A lead gets one follow-up.</p>
          <details className="mb-3"><summary>Previous email</summary><div className="email-body">{fu.body}</div></details>
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 180 }} placeholder="Write the follow-up…" aria-label="Follow-up text" />
        </Modal>
      )}
    </>
  );
}

// ---------- brief & mailboxes ----------

function BriefEditor({ campaign, onSaved }: { campaign: Campaign; onSaved: (d: Detail) => void }) {
  const [b, setB] = useState(campaign);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setB(campaign); setDirty(false); }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Campaign>) => { setB((x) => ({ ...x, ...patch })); setDirty(true); };

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setErr(null);
    try {
      const { name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject, model_emails } = b;
      onSaved(await api<Detail>(`/api/campaigns/${campaign.id}`, { method: "PATCH", body: { name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject, model_emails } }));
      setDirty(false);
      toast.success("Brief saved");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }, [b, campaign.id, onSaved, saving]);

  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); } };
    window.addEventListener("beforeunload", before);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("beforeunload", before); window.removeEventListener("keydown", key); };
  }, [dirty, save]);

  return (
    <div className="card">
      <div className="card-head"><div><h3>Drafting brief</h3><div className="card-sub">What the AI follows when it writes each first email.</div></div></div>
      <div className="card-body">
        <ErrorBar error={err} onClose={() => setErr(null)} />
        <Field label="Campaign name" htmlFor="b-name"><input id="b-name" value={b.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Method">
          <div role="radiogroup" className="row" style={{ gap: 16 }}>
            <label className="check-label"><input type="radio" name="method" checked={b.method === "four_step"} onChange={() => set({ method: "four_step" })} /> 4-step framework</label>
            <label className="check-label"><input type="radio" name="method" checked={b.method === "example"} onChange={() => set({ method: "example" })} /> Imitate an example email</label>
          </div>
        </Field>
        {b.method === "four_step" ? (
          <>
            <Field label="Subject" htmlFor="b-subj" hint="An exact subject, or guidance for one. Blank lets the AI pick a short personal subject.">
              <input id="b-subj" value={b.subject_guide} onChange={(e) => set({ subject_guide: e.target.value })} placeholder='e.g. "quick one {first name}"' />
            </Field>
            <Field label="1 · Personalisation" htmlFor="b-p" hint="The AI gets the most freedom here and uses the lead’s research from the sheet.">
              <textarea id="b-p" value={b.personalisation} onChange={(e) => set({ personalisation: e.target.value })} placeholder="e.g. open with their latest launch or post; Salam for Gulf leads" />
            </Field>
            <Field label="2 · Who am I?" htmlFor="b-w"><textarea id="b-w" value={b.who_am_i} onChange={(e) => set({ who_am_i: e.target.value })} placeholder="Who you are + one specific result" /></Field>
            <Field label="3 · Offer" htmlFor="b-o"><textarea id="b-o" value={b.offer} onChange={(e) => set({ offer: e.target.value })} placeholder="Observation + low-risk offer or guarantee" /></Field>
            <Field label="4 · Call to action" htmlFor="b-c"><textarea id="b-c" value={b.cta} onChange={(e) => set({ cta: e.target.value })} placeholder="One specific, easy ask" /></Field>
          </>
        ) : (
          <>
            <Field label="Example subject" htmlFor="b-es" hint="Subjects are written in this style, or kept as is if nothing in it is lead-specific.">
              <input id="b-es" value={b.example_subject} onChange={(e) => set({ example_subject: e.target.value })} placeholder="e.g. quick one Sarah" />
            </Field>
            <Field label="Example email" htmlFor="b-ee" hint="The AI imitates its structure, tone and offer.">
              <textarea id="b-ee" value={b.example_email} onChange={(e) => set({ example_email: e.target.value })} style={{ minHeight: 220 }} />
            </Field>
          </>
        )}
        <Field label="Model emails" hint="Optional: past emails that got good results.">
          <div className="stack" style={{ gap: 8 }}>
            {b.model_emails.map((m, i) => (
              <div key={i} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                <textarea value={m} aria-label={`Model email ${i + 1}`} onChange={(e) => set({ model_emails: b.model_emails.map((x, j) => (j === i ? e.target.value : x)) })} className="grow" />
                <Button variant="ghost" size="sm" icon="x" aria-label="Remove model email" onClick={() => set({ model_emails: b.model_emails.filter((_, j) => j !== i) })} />
              </div>
            ))}
            <div><Button size="sm" icon="plus" onClick={() => set({ model_emails: [...b.model_emails, ""] })}>Add model email</Button></div>
          </div>
        </Field>
        {dirty && (
          <div className="dirty-bar">
            <span className="grow">Unsaved changes <span className="kbd" style={{ color: "inherit", borderColor: "currentColor", opacity: 0.6 }}>Ctrl S</span></span>
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => { setB(campaign); setDirty(false); }}>Revert</Button>
            <Button size="sm" variant="primary" pending={saving} onClick={save}>Save brief</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function equalPercentages(ids: number[]): Record<number, number> {
  if (ids.length === 0) return {};
  const base = Math.floor(100 / ids.length);
  const rem = 100 - base * ids.length;
  return Object.fromEntries(ids.map((id, i) => [id, base + (i < rem ? 1 : 0)]));
}

function toPercentages(ids: number[], weights: Record<number, number>): Record<number, number> {
  if (ids.length === 0) return {};
  const raw = ids.map((id) => Math.max(1, Number(weights[id] ?? 1)));
  const sum = raw.reduce((a, b) => a + b, 0);
  if (sum === 100) return Object.fromEntries(ids.map((id, i) => [id, raw[i]]));
  const exact = raw.map((w) => (w * 100) / sum);
  const floored = exact.map((x) => Math.max(1, Math.floor(x)));
  let diff = 100 - floored.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; diff > 0; k++) { floored[order[k % order.length].i]++; diff--; }
  for (let k = order.length - 1; diff < 0; k--) {
    const idx = order[((k % order.length) + order.length) % order.length].i;
    if (floored[idx] > 1) { floored[idx]--; diff++; }
  }
  return Object.fromEntries(ids.map((id, i) => [id, floored[i]]));
}

function MailboxPicker({ campaignId, selected, weights, mailboxes, disabled, busy, onChange, onReassign, reassigning }: {
  campaignId: number; selected: number[]; weights: Record<number, number>; mailboxes: Mailbox[] | null; disabled: boolean; busy: boolean;
  onChange: (ids: number[], weights?: Record<number, number>, done?: string) => void; onReassign: (id: number) => void; reassigning: (id: number) => boolean;
}) {
  const basePct = useMemo(() => toPercentages(selected, weights), [selected, weights]);
  const [draftPct, setDraftPct] = useState<Record<number, number>>(basePct);
  const syncKey = useMemo(() => selected.map((id) => `${id}:${basePct[id] ?? 0}`).join(","), [selected, basePct]);
  useEffect(() => { setDraftPct(basePct); }, [syncKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const showSplit = selected.length >= 2;
  const totalPct = selected.reduce((sum, id) => sum + (Number(draftPct[id]) || 0), 0);
  const splitValid = selected.every((id) => Number.isInteger(draftPct[id]) && draftPct[id] >= 1) && totalPct === 100;
  const splitDirty = showSplit && selected.some((id) => draftPct[id] !== basePct[id]);
  const eqPct = useMemo(() => equalPercentages(selected), [selected]);
  const isEqual = showSplit && selected.every((id) => draftPct[id] === eqPct[id]);

  function setPct(id: number, raw: string) {
    const v = raw === "" ? 0 : Math.max(0, Math.min(99, Math.trunc(Number(raw) || 0)));
    setDraftPct((prev) => {
      if (selected.length === 2 && v >= 1 && v <= 99) {
        const other = selected.find((x) => x !== id)!;
        return { ...prev, [id]: v, [other]: 100 - v };
      }
      return { ...prev, [id]: v };
    });
  }

  return (
    <div className="card" style={{ alignSelf: "start" }}>
      <div className="card-head">
        <div><h3>Sending mailboxes</h3><div className="card-sub">Choose sending mailboxes and how leads are split across them. Limits are shared across campaigns.</div></div>
        {busy && <Spinner />}
      </div>
      <div className="card-body stack">
        {!mailboxes ? <Skeleton h={48} /> : mailboxes.length === 0 ? (
          <EmptyState icon="mail" title="No mailboxes yet" action={<Link className="btn primary" href="/mailboxes">Connect one</Link>} />
        ) : mailboxes.map((m) => {
          const elsewhere = m.campaigns.filter((x) => x.id !== campaignId).map((x) => x.name);
          const on = selected.includes(m.id);
          return (
            <div key={m.id} className="stack" style={{ gap: 8, paddingBottom: 12, borderBottom: "1px solid var(--border)" }}>
              <div className="row between" style={{ flexWrap: "nowrap" }}>
                <label className="check-label" style={{ minWidth: 0 }}>
                  <input type="checkbox" checked={on} disabled={disabled || busy} onChange={() => {
                    const nextIds = on ? selected.filter((x) => x !== m.id) : [...selected, m.id];
                    onChange(nextIds, equalPercentages(nextIds));
                  }} />
                  <Avatar name={m.email} size={22} round /><span className="truncate">{m.email}</span>
                </label>
                <div className="row tight" style={{ flexWrap: "nowrap" }}>
                  {on && showSplit && (
                    <label className="row tight" style={{ flexWrap: "nowrap", gap: 4 }}>
                      <input type="number" min={1} max={99} step={1} value={draftPct[m.id] || ""} disabled={disabled || busy}
                        aria-label={`Split percentage for ${m.email}`}
                        onChange={(e) => setPct(m.id, e.target.value)}
                        style={{ width: 58, padding: "3px 6px", textAlign: "right" }} />
                      <span className="muted small-text">%</span>
                    </label>
                  )}
                  <Badge value={m.status} />
                </div>
              </div>
              <UsageLine m={m} />
              {elsewhere.length > 0 && <div className="muted small-text">Also used by {elsewhere.join(", ")}</div>}
              {on && m.status === "error" && (
                <div className="callout bad" style={{ margin: 0 }}>
                  <Icon name="alert" className="callout-icon" />
                  <div className="grow small-text">{m.last_error}</div>
                  <Button size="sm" pending={reassigning(m.id)} onClick={() => onReassign(m.id)}>Move its emails</Button>
                </div>
              )}
            </div>
          );
        })}
        {showSplit && (
          <div className="row between" style={{ gap: 8 }}>
            <span className="small-text" style={{ color: splitValid ? "var(--text-3)" : "var(--warn)" }}>
              Split total: <strong>{totalPct}%</strong>{!splitValid && " (must add up to 100%)"}
            </span>
            <div className="row tight">
              {!isEqual && <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={() => setDraftPct(eqPct)}>Equal</Button>}
              {splitDirty && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setDraftPct(basePct)}>Revert</Button>}
              {splitDirty && <Button size="sm" variant="primary" disabled={disabled || busy || !splitValid} onClick={() => onChange(selected, draftPct, "Mailbox split saved")}>Save split</Button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
