"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtDay, fmtTime, parseDate, plural, toLocalInput, useData, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { UsageLine, type MailboxUsage } from "@/components/cards";
import { Icon } from "@/components/icons";
import { LinkInsertButton } from "@/components/LinkInsert";
import { FALLBACK_TIMEZONES, fmtLocalTime } from "@/lib/timezone";
import {
  Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, Modal, MoreMenu, PageHeader, promptDialog,
  Segmented, Skeleton, SkeletonCards, Spinner, Stat, Tabs, toast,
} from "@/components/ui";

interface BriefFields {
  method: "four_step" | "example" | "locked_offer"; personalisation: string; who_am_i: string; offer: string; cta: string;
  example_email: string; subject_guide: string; example_subject: string;
  locked_subject?: string; locked_template?: string;
  model_emails: string[]; signature?: string; rules?: string; constraints?: string;
}
interface Campaign extends BriefFields {
  id: number; name: string; ab_enabled: boolean; variant_b: BriefFields; status: string; period_start: string | null; period_end: string | null;
}
interface Email {
  id: number; kind: "first" | "followup"; parent_email_id: number | null; lead_org: string; lead_name: string; lead_location?: string;
  variant: "A" | "B"; resolved_tz?: string | null; to_addr: string;
  subject: string; body: string; status: string; scheduled_at: string | null; sent_at: string | null; last_error: string | null;
  mailbox_id: number | null; mailbox_email: string | null; replied: number; attempts: number; deferrals: number;
}
interface Attachment {
  id: number; name: string; filename: string; mime_type: string; size_bytes: number; include_in_followups?: number;
}
interface AbStat { label: string; sent: number; bounced: number; replied: number; positive: number }
interface Detail {
  campaign: Campaign; mailboxIds: number[]; mailboxWeights: Record<number, number>;
  attachments: Attachment[]; abStats: AbStat[]; emails: Email[];
}
interface Mailbox extends MailboxUsage { label: string; signature?: string; last_error: string | null; campaigns: { id: number; name: string }[] }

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

      {data.abStats && data.abStats.length > 0 && (
        <div className="card card-pad mb-3">
          <div className="row between mb-2">
            <h3 style={{ fontSize: 13 }}>A/B test performance</h3>
            <span className="muted small-text">First emails · 50/50 split</span>
          </div>
          <div className="grid2">
            {data.abStats.map((r) => {
              const del = r.sent - r.bounced;
              const rr = del ? `${((r.replied / del) * 100).toFixed(1)}%` : "–";
              const pr = del ? `${((r.positive / del) * 100).toFixed(1)}%` : "–";
              return (
                <div key={r.label} className="row between" style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: "8px 12px" }}>
                  <strong>{r.label}</strong>
                  <span className="small-text text-2 num">
                    {r.sent} sent · <strong>{r.replied}</strong> replied ({rr}) · <strong>{r.positive}</strong> interested ({pr})
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Tabs value={view ?? "drafts"} onChange={setView} items={[
        { key: "drafts", label: "Drafts", count: drafts.length },
        { key: "queue", label: "Queue", count: queue.length },
        { key: "sent", label: "Sent", count: sent.length },
        { key: "settings", label: "Brief & mailboxes" },
      ]} />

      {view === "drafts" && (
        <DraftsView
          drafts={drafts}
          abEnabled={c.ab_enabled}
          campaignSigA={c.signature ?? ""}
          campaignSigB={c.variant_b?.signature ?? ""}
          attachments={data.attachments ?? []}
          mailboxes={(mbData?.mailboxes ?? []).filter((m) => data.mailboxIds.includes(m.id))}
          url={url}
          act={act}
          pend={pend}
        />
      )}
      {view === "queue" && <QueueView queue={queue} abEnabled={c.ab_enabled} url={url} act={act} pend={pend} onScheduled={() => void reload()} />}
      {view === "sent" && <SentList emails={sent} all={emails} abEnabled={c.ab_enabled} attachments={data.attachments ?? []} act={act} pend={pend} />}
      <div hidden={view !== "settings"}>
        <div className="grid2">
          <BriefEditor campaign={c} onSaved={(d) => setData(d)} />
          <div className="stack">
            <MailboxPicker campaignId={c.id} selected={data.mailboxIds} weights={data.mailboxWeights ?? {}} mailboxes={mbData?.mailboxes ?? null} disabled={c.status === "archived"} busy={pend.is("mailboxes")}
              onChange={(ids, mailboxWeights, done) => act("mailboxes", async () => { setData(await api<Detail>(url, { method: "PATCH", body: { mailboxIds: ids, mailboxWeights } })); await reloadMb(); }, done)}
              onReassign={(mid) => act(`reassign:${mid}`, () => api(`${url}/reassign`, { body: { mailboxId: mid } }), "Emails moved to the other mailboxes")}
              reassigning={(mid) => pend.is(`reassign:${mid}`)} />
            <AttachmentsCard campaignId={c.id} attachments={data.attachments ?? []} disabled={c.status === "archived"} onChanged={() => void reload()} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- drafts: list + editor ----------

type Pend = ReturnType<typeof usePending>;
type Edit = { id: number; subject: string; body: string; baseSubject: string; baseBody: string };

function VariantPill({ v, show }: { v: "A" | "B"; show: boolean }) {
  if (!show && v !== "B") return null;
  return <span className={`pill ${v === "B" ? "accent" : "info"}`} style={{ fontSize: 11, padding: "1px 6px" }}>{v}</span>;
}

function lintDraft(subject: string, body: string): { words: number; warnings: string[] } {
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const combined = `${subject}\n${body}`;
  const warnings: string[] = [];
  if (/\{\{[^}]+\}\}/.test(combined)) warnings.push("Contains {{placeholder}}");
  // Ignore valid markdown links [label](https://...) when checking for leftover [placeholder] brackets.
  const withoutLinks = combined.replace(/\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/g, "");
  if (/\[[^\]]{1,40}\]/.test(withoutLinks)) warnings.push("Contains [bracket] placeholder");
  if (/\bnot found\b/i.test(combined)) warnings.push('Contains "Not found"');
  if (words > 140) warnings.push(`Long (${words} words)`);
  return { words, warnings };
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CONTEXT_FIELDS: [string, string][] = [
  ["Personal hook / common ground", "Personal hook"],
  ["Problems / signals", "Problems & signals"],
  ["Personalisation notes", "Personalisation"],
  ["Company info", "Company"],
  ["Fit reason", "Why this fit"],
  ["Location", "Location"],
];

function DraftsView({
  drafts, abEnabled, campaignSigA, campaignSigB, attachments, mailboxes, url, act, pend,
}: {
  drafts: Email[]; abEnabled: boolean; campaignSigA: string; campaignSigB: string; attachments: Attachment[]; mailboxes: Mailbox[]; url: string; act: Act; pend: Pend;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [showCtx, setShowCtx] = useState(false);
  const [ctxCache, setCtxCache] = useState<Record<number, Record<string, string> | null>>({});
  const [ctxLoading, setCtxLoading] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenNote, setRegenNote] = useState("");
  const [regenVariant, setRegenVariant] = useState<"A" | "B">("A");
  const cur = drafts.find((d) => d.id === sel) ?? drafts[0] ?? null;
  const dirty = !!edit && edit.id === cur?.id && (edit.subject !== edit.baseSubject || edit.body !== edit.baseBody);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setRegenOpen(false);
    setRegenNote("");
    if (cur) setRegenVariant(cur.variant);
  }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showCtx || !cur || cur.id in ctxCache) return;
    let alive = true;
    setCtxLoading(true);
    api<{ fields: Record<string, string> | null }>(`/api/emails/${cur.id}/context`)
      .then((r) => { if (alive) setCtxCache((c) => ({ ...c, [cur.id]: r.fields })); })
      .catch(() => { if (alive) setCtxCache((c) => ({ ...c, [cur.id]: null })); })
      .finally(() => { if (alive) setCtxLoading(false); });
    return () => { alive = false; };
  }, [showCtx, cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
  async function runRegenerate(instruction?: string, variant?: "A" | "B") {
    if (!cur) return;
    if (dirty && !(await confirmDialog({ title: "Regenerate this draft?", body: "Your unsaved edits to this draft will be replaced by a new AI draft.", confirmLabel: "Regenerate" }))) return;
    setEdit(null);
    setRegenOpen(false);
    setRegenNote("");
    await act(`regen:${cur.id}`, () => api(`/api/emails/${cur.id}/regenerate`, { body: { instruction: instruction?.trim() || undefined, variant } }), "Regenerating…");
  }
  async function sendTest() {
    if (!cur || !edit) return;
    let last = "";
    try { last = localStorage.getItem("testEmailTo") ?? ""; } catch {}
    const to = await promptDialog({
      title: "Send test email",
      label: "Recipient email",
      initial: last,
      hint: "Sends this draft (including embedded links, signature, and campaign attachments) with [TEST] in the subject.",
      confirmLabel: "Send test",
    });
    if (!to) return;
    try { localStorage.setItem("testEmailTo", to.trim()); } catch {}
    await pend.run(`test:${cur.id}`, async () => {
      try {
        const r = await api<{ from: string; to: string; attachments: number }>(`/api/emails/${cur.id}/test`, {
          body: { to: to.trim(), subject: edit.subject, body: edit.body },
        });
        toast.success(`Test sent from ${r.from} to ${r.to}${r.attachments ? ` (${plural(r.attachments, "attachment")})` : ""}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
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
      if (e.key.toLowerCase() === "r" && cur?.kind === "first") { e.preventDefault(); setRegenOpen((o) => !o); }
      if (e.key.toLowerCase() === "d" && cur) { e.preventDefault(); void discardCur(); }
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
  const lint = edit ? lintDraft(edit.subject, edit.body) : null;
  const ctxFields = cur ? ctxCache[cur.id] : undefined;
  const campSig = cur?.variant === "B" && abEnabled ? (campaignSigB.trim() || campaignSigA.trim()) : campaignSigA.trim();
  const sigPreview = campSig || (mailboxes.find((m) => m.signature?.trim())?.signature?.trim() ?? "");
  const sigSource = campSig ? "Campaign signature" : "Mailbox signature";
  const activeAttachments = cur ? attachments.filter((a) => cur.kind === "first" || Boolean(a.include_in_followups)) : [];

  return (
    <>
      <div className="toolbar">
        <span className="text-2">{plural(drafts.length, "draft")} · {ready} ready</span>
        <span className="muted small-text">
          <span className="kbd">J</span>/<span className="kbd">K</span> move · <span className="kbd">R</span> regen · <span className="kbd">D</span> discard · <span className="kbd">Ctrl</span>+<span className="kbd">Enter</span> confirm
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
                  <span className="row tight" style={{ flexWrap: "nowrap" }}>
                    <VariantPill v={d.variant} show={abEnabled} />
                    {d.status === "generating" ? <Spinner size={12} /> : d.last_error ? <Icon name="alert" size={14} style={{ color: "var(--bad)" }} /> : null}
                  </span>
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
                  <div className="row tight">
                    <span className="cell-strong truncate">{cur.lead_org}</span>
                    <VariantPill v={cur.variant} show={abEnabled} />
                    {cur.kind === "followup" && <Badge value="followup" />}
                  </div>
                  <div className="editor-meta"><span>{cur.lead_name}</span><span className="mono">{cur.to_addr}</span></div>
                </div>
              </div>
              <div className="row tight">
                <Button size="sm" variant={showCtx ? "secondary" : "ghost"} icon="info" onClick={() => setShowCtx((v) => !v)}>
                  Lead context
                </Button>
                {dirty && <span className="pill warn"><span className="dot" />Unsaved</span>}
              </div>
            </div>
            {showCtx && (
              <div style={{ background: "var(--surface-2)", borderBottom: "1px solid var(--border)", padding: "10px 16px" }}>
                {ctxLoading ? (
                  <div className="row muted small-text"><Spinner size={12} />Loading lead research from sheet…</div>
                ) : !ctxFields ? (
                  <div className="muted small-text">Lead research not available from the sheet.</div>
                ) : (
                  <div className="stack" style={{ gap: 6 }}>
                    <div className="row tight">
                      {ctxFields.Website && <a className="btn sm" href={/^https?:/.test(ctxFields.Website) ? ctxFields.Website : `https://${ctxFields.Website}`} target="_blank" rel="noreferrer"><Icon name="external" size={12} />Website</a>}
                      {/linkedin\.com\/in\//i.test(ctxFields["LinkedIn (person)"] ?? "") && <a className="btn sm" href={ctxFields["LinkedIn (person)"]} target="_blank" rel="noreferrer"><Icon name="linkedin" size={12} />LinkedIn</a>}
                      {ctxFields["Job title"] && <span className="muted small-text">{ctxFields["Job title"]}</span>}
                    </div>
                    {CONTEXT_FIELDS.filter(([k]) => ctxFields[k] && !/^(not found|not checked)$/i.test(ctxFields[k])).map(([k, title]) => (
                      <div key={k} className="small-text">
                        <strong className="text-2">{title}:</strong> <span>{ctxFields[k]}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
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
                  <div style={{ height: 1, background: "var(--border)", margin: "4px 0 8px" }} />
                  <div className="row between" style={{ marginBottom: 6 }}>
                    <div className="row tight">
                      <LinkInsertButton textareaRef={bodyRef} value={edit.body} onChange={(body) => setEdit({ ...edit, body })} />
                    </div>
                    <div className="row tight small-text">
                      {lint && lint.warnings.map((w) => <span key={w} className="pill warn"><span className="dot" />{w}</span>)}
                      {lint && <span className="muted num">{plural(lint.words, "word")}</span>}
                    </div>
                  </div>
                  <textarea ref={bodyRef} className="body" value={edit.body} aria-label="Email body" onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                  {sigPreview && (
                    <div className="mt-2 small-text muted" style={{ borderTop: "1px dashed var(--border)", paddingTop: 8, whiteSpace: "pre-wrap" }}>
                      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 2 }}>{sigSource} preview</div>
                      {sigPreview}
                    </div>
                  )}
                  {activeAttachments.length > 0 && (
                    <div className="row tight mt-2">
                      <span className="muted small-text">Attachments:</span>
                      {activeAttachments.map((a) => (
                        <span key={a.id} className="chip plain" title={a.filename}>{a.name} ({fmtSize(a.size_bytes)})</span>
                      ))}
                    </div>
                  )}
                  {regenOpen && cur.kind === "first" && (
                    <div className="mt-3" style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: 10 }}>
                      <div className="row tight" style={{ flexWrap: "wrap" }}>
                        <input autoFocus className="grow" value={regenNote} onChange={(e) => setRegenNote(e.target.value)}
                          placeholder="Optional instruction (e.g. shorter, mention their app, more casual)…"
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void runRegenerate(regenNote, regenVariant); } if (e.key === "Escape") setRegenOpen(false); }} />
                        {abEnabled && (
                          <Segmented label="Variant" value={regenVariant} onChange={setRegenVariant} items={[{ key: "A", label: "Variant A" }, { key: "B", label: "Variant B" }]} />
                        )}
                        <Button size="sm" variant="primary" icon="refresh" onClick={() => void runRegenerate(regenNote, regenVariant)}>Regenerate</Button>
                        <Button size="sm" variant="ghost" onClick={() => setRegenOpen(false)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="modal-foot" style={{ justifyContent: "space-between" }}>
                  <div className="row">
                    {cur.kind === "first" && (
                      <Button size="sm" icon="refresh" pending={pend.is(`regen:${cur.id}`)} disabled={!!busyCur} onClick={() => setRegenOpen((o) => !o)}>
                        Regenerate
                      </Button>
                    )}
                    <Button size="sm" icon="send" pending={pend.is(`test:${cur.id}`)} disabled={!!busyCur || !edit.body.trim()} onClick={sendTest}>
                      Send test
                    </Button>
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

function QueueView({ queue, abEnabled, url, act, pend, onScheduled }: { queue: Email[]; abEnabled: boolean; url: string; act: Act; pend: Pend; onScheduled: () => void }) {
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
                <span className="t">
                  {e.scheduled_at ? fmtTime(e.scheduled_at) : "—"}
                  {e.scheduled_at && e.resolved_tz && (
                    <span className="muted" style={{ display: "block", fontSize: 10.5 }} title={`${e.lead_location || ""} (${e.resolved_tz})`}>
                      {fmtLocalTime(e.scheduled_at, e.resolved_tz)}
                    </span>
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="row tight" style={{ flexWrap: "nowrap" }}>
                    <strong className="truncate">{e.lead_org}</strong>
                    <span className="muted small-text truncate">· {e.lead_name}</span>
                    <VariantPill v={e.variant} show={abEnabled} />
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
  const [end, setEnd] = useState(toLocalInput(new Date(now.getTime() + 24 * 3600_000)));
  const [also, setAlso] = useState(false);
  const [businessHours, setBusinessHours] = useState(true);
  const [fallbackTz, setFallbackTz] = useState("Asia/Karachi");
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const s = new Date(start).getTime(), e = new Date(end).getTime();
  const count = waiting + (also ? scheduled : 0);
  const invalid = isNaN(s) || isNaN(e) ? "Pick both times." : e <= s ? "The end must be after the start." : e < Date.now() ? "The end is in the past." : null;

  function applyPreset(days: number) {
    const t = new Date();
    const sDate = new Date(t.getTime() + 5 * 60_000);
    const eDate = new Date(t.getTime() + days * 24 * 3600_000);
    setStart(toLocalInput(sDate));
    setEnd(toLocalInput(eDate));
  }

  async function go(force: boolean) {
    if (invalid || busy || count === 0) return;
    setBusy(true);
    setModalErr(null);
    try {
      const r = await api<{ applied: boolean; warnings: Warning[]; count: number; status?: string }>(`${campaignUrl}/schedule`, {
        body: {
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
          force,
          includeScheduled: also,
          businessHours,
          fallbackTz,
        },
      });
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
        <div>
          <h3>Schedule sending</h3>
          <div className="card-sub">
            {businessHours
              ? "Each lead is scheduled at a random time between 9:00 AM and 5:00 PM in their own state/country time zone (US, AU, Gulf, UK, PK, etc.)."
              : "Emails go out at random times between these two moments. Only emails still waiting for a time are moved; ones already scheduled keep theirs."}
          </div>
        </div>
        <div className="row tight">
          <Button size="sm" variant="ghost" onClick={() => applyPreset(1)}>Next 24h</Button>
          <Button size="sm" variant="ghost" onClick={() => applyPreset(3)}>Next 3 days</Button>
          <Button size="sm" variant="ghost" onClick={() => applyPreset(5)}>Next 5 days</Button>
        </div>
      </div>
      <div className="scheduler">
        <Field label="From" htmlFor="sch-s"><input id="sch-s" type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} /></Field>
        <Field label="Until" htmlFor="sch-e"><input id="sch-e" type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} /></Field>
        <Button variant="primary" icon="send" pending={busy && !warnings} disabled={count === 0 || !!invalid} onClick={() => go(false)}>Schedule {count ? plural(count, "email") : ""}</Button>
        <span className="muted small-text" style={{ paddingBottom: 8 }}>Times in {tz}</span>
      </div>
      <div className="row mt-3" style={{ gap: 16 }}>
        <label className="check-label">
          <input type="checkbox" checked={businessHours} onChange={(ev) => setBusinessHours(ev.target.checked)} />
          Auto business hours (9:00–17:00 in each lead’s time zone)
        </label>
        {businessHours && (
          <label className="row tight small-text muted">
            <span>Fallback TZ:</span>
            <select value={fallbackTz} onChange={(ev) => setFallbackTz(ev.target.value)} style={{ padding: "3px 8px", fontSize: 12.5 }}>
              {FALLBACK_TIMEZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {scheduled > 0 && (
        <label className="check-label mt-2">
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

function Thread({ e, depth, all, abEnabled, attachments, onFollowup, act, pend }: { e: Email; depth: number; all: Email[]; abEnabled: boolean; attachments: Attachment[]; onFollowup: (e: Email) => void; act: Act; pend: Pend }) {
  const kids = all.filter((c) => c.parent_email_id === e.id && c.status !== "cancelled");
  const atts = attachments.filter((a) => e.kind === "first" || Boolean(a.include_in_followups));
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
                {depth === 0 && <VariantPill v={e.variant} show={abEnabled} />}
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
        <details className="mt-2">
          <summary>{e.subject}</summary>
          <div className="email-body">{e.body}</div>
          {atts.length > 0 && <div className="row tight mt-2">{atts.map((a) => <span key={a.id} className="chip plain">{a.name}</span>)}</div>}
        </details>
      </div>
      {kids.length > 0 && (
        <div className="thread-children">{kids.map((c) => <Thread key={c.id} e={c} depth={depth + 1} all={all} abEnabled={abEnabled} attachments={attachments} onFollowup={onFollowup} act={act} pend={pend} />)}</div>
      )}
    </div>
  );
}

function SentList({ emails, all, abEnabled, attachments, act, pend }: { emails: Email[]; all: Email[]; abEnabled: boolean; attachments: Attachment[]; act: Act; pend: Pend }) {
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
      {firsts.map((e) => <Thread key={e.id} e={e} depth={0} all={all} abEnabled={abEnabled} attachments={attachments} act={act} pend={pend} onFollowup={(x) => { setFu(x); setText(""); setErr(null); }} />)}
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
  const [tab, setTab] = useState<"A" | "B">("A");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pRef = useRef<HTMLTextAreaElement>(null);
  const wRef = useRef<HTMLTextAreaElement>(null);
  const oRef = useRef<HTMLTextAreaElement>(null);
  const cRef = useRef<HTMLTextAreaElement>(null);
  const eeRef = useRef<HTMLTextAreaElement>(null);
  const ltRef = useRef<HTMLTextAreaElement>(null);
  const sigRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setB(campaign); setDirty(false); setTab("A"); }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Campaign>) => { setB((x) => ({ ...x, ...patch })); setDirty(true); };

  const active: BriefFields = tab === "B" && b.ab_enabled ? b.variant_b : b;
  const setActive = (patch: Partial<BriefFields>) => {
    if (tab === "B" && b.ab_enabled) {
      setB((x) => ({ ...x, variant_b: { ...x.variant_b, ...patch } }));
    } else {
      setB((x) => ({ ...x, ...patch }));
    }
    setDirty(true);
  };

  const copyAToB = () => {
    setB((x) => ({
      ...x,
      variant_b: {
        method: x.method, personalisation: x.personalisation, who_am_i: x.who_am_i, offer: x.offer, cta: x.cta,
        example_email: x.example_email, subject_guide: x.subject_guide, example_subject: x.example_subject,
        locked_subject: x.locked_subject ?? "", locked_template: x.locked_template ?? "",
        model_emails: [...x.model_emails], signature: x.signature ?? "", rules: x.rules ?? "", constraints: x.constraints ?? "",
      },
    }));
    setDirty(true);
    toast.success("Copied Variant A into Variant B");
  };

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setErr(null);
    try {
      const {
        name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject,
        locked_subject, locked_template, model_emails, signature, rules, constraints, ab_enabled, variant_b,
      } = b;
      onSaved(await api<Detail>(`/api/campaigns/${campaign.id}`, {
        method: "PATCH",
        body: {
          name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject,
          locked_subject: locked_subject ?? "", locked_template: locked_template ?? "",
          model_emails, signature: signature ?? "", rules: rules ?? "", constraints: constraints ?? "", ab_enabled, variant_b,
        },
      }));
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

  const linkField = (
    id: string,
    label: string,
    ref: React.RefObject<HTMLTextAreaElement | null>,
    value: string,
    onChange: (v: string) => void,
    opts?: { hint?: string; placeholder?: string; minHeight?: number },
  ) => (
    <div className="field">
      <div className="row between" style={{ marginBottom: 4 }}>
        <label htmlFor={id} style={{ margin: 0 }}>{label}</label>
        <LinkInsertButton textareaRef={ref} value={value} onChange={onChange} />
      </div>
      <textarea ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={opts?.placeholder} style={opts?.minHeight ? { minHeight: opts.minHeight } : undefined} />
      {opts?.hint && <div className="hint">{opts.hint}</div>}
    </div>
  );

  return (
    <div className="card">
      <div className="card-head"><div><h3>Drafting brief</h3><div className="card-sub">What the AI follows when it writes each first email. Select any words and click <strong>Insert link</strong> (or Ctrl+K) to embed a hyperlink.</div></div></div>
      <div className="card-body">
        <ErrorBar error={err} onClose={() => setErr(null)} />
        <Field label="Campaign name" htmlFor="b-name"><input id="b-name" value={b.name} onChange={(e) => set({ name: e.target.value })} /></Field>

        <div className="field">
          <div className="row between">
            <label className="check-label">
              <input type="checkbox" checked={b.ab_enabled} onChange={(e) => {
                const on = e.target.checked;
                set({ ab_enabled: on });
                if (!on) setTab("A");
              }} />
              Enable A/B testing (50/50 split)
            </label>
            {b.ab_enabled && (
              <div className="row tight">
                <Segmented label="Variant" value={tab} onChange={setTab} items={[{ key: "A", label: "Variant A" }, { key: "B", label: "Variant B" }]} />
                {tab === "B" && <Button size="sm" variant="ghost" icon="copy" onClick={copyAToB}>Copy A → B</Button>}
              </div>
            )}
          </div>
          {b.ab_enabled && <div className="hint">Half of newly drafted leads use Variant A and half use Variant B. Compare reply rates in Stats.</div>}
        </div>

        <Field label="Method">
          <div role="radiogroup" className="row" style={{ gap: 16 }}>
            <label className="check-label"><input type="radio" name={`method-${tab}`} checked={active.method === "four_step"} onChange={() => setActive({ method: "four_step" })} /> 4-step framework</label>
            <label className="check-label"><input type="radio" name={`method-${tab}`} checked={active.method === "example"} onChange={() => setActive({ method: "example" })} /> Imitate an example email</label>
            <label className="check-label"><input type="radio" name={`method-${tab}`} checked={active.method === "locked_offer"} onChange={() => setActive({ method: "locked_offer" })} /> Locked template (&#123;&#123;slots&#125;&#125;)</label>
          </div>
        </Field>
        {active.method === "four_step" ? (
          <>
            <Field label="Subject" htmlFor="b-subj" hint="An exact subject, or guidance for one. Blank lets the AI pick a short personal subject.">
              <input id="b-subj" value={active.subject_guide} onChange={(e) => setActive({ subject_guide: e.target.value })} placeholder='e.g. "quick one {first name}"' />
            </Field>
            {linkField("b-p", "1 · Personalisation", pRef, active.personalisation, (personalisation) => setActive({ personalisation }), {
              hint: "The AI gets the most freedom here and uses the lead’s research from the sheet.",
              placeholder: "e.g. open with their latest launch or post; Salam for Gulf leads",
            })}
            {linkField("b-w", "2 · Who am I?", wRef, active.who_am_i, (who_am_i) => setActive({ who_am_i }), {
              placeholder: "Who you are + one specific result (select words to embed a link)",
            })}
            {linkField("b-o", "3 · Offer", oRef, active.offer, (offer) => setActive({ offer }), {
              placeholder: "Observation + low-risk offer or guarantee",
            })}
            {linkField("b-c", "4 · Call to action", cRef, active.cta, (cta) => setActive({ cta }), {
              placeholder: "One specific, easy ask",
            })}
          </>
        ) : active.method === "locked_offer" ? (
          <>
            <Field label="Locked subject" htmlFor="b-ls" hint="Everything outside {{...}} stays verbatim. Leave blank to let the AI write a short 2–5 word subject.">
              <input id="b-ls" value={active.locked_subject ?? ""} onChange={(e) => setActive({ locked_subject: e.target.value })} placeholder="e.g. quick question about {{company name}}" />
            </Field>
            {linkField("b-lt", "Locked email template", ltRef, active.locked_template ?? "", (locked_template) => setActive({ locked_template }), {
              hint: "100% locked outside {{...}}. Put instructions or fields inside double curly braces — the AI only fills those slots from lead data and code splices them into your exact text.",
              placeholder: "Hi {{first name}},\n\n{{1-sentence operational opener from their Google reviews or active ads}}\n\nWe help clinics text missed callers back in 60s and book them automatically.\n\nMind if I send a 45-sec demo?",
              minHeight: 220,
            })}
            {(() => {
              const found = [...`${active.locked_subject ?? ""}\n${active.locked_template ?? ""}`.matchAll(/\{\{([\s\S]*?)\}\}/g)]
                .map((m) => m[1].trim()).filter(Boolean);
              return (
                <div className="field" style={{ marginTop: -8 }}>
                  <div className="hint">
                    {found.length === 0
                      ? "No {{slots}} detected — this template will be sent verbatim with zero AI rewriting."
                      : <>Detected {plural(found.length, "AI slot")}: {found.map((s, i) => <span key={i} className="pill info" style={{ marginRight: 6, fontSize: 11 }}>{`{{${s}}}`}</span>)}</>}
                  </div>
                </div>
              );
            })()}
          </>
        ) : (
          <>
            <Field label="Example subject" htmlFor="b-es" hint="Subjects are written in this style, or kept as is if nothing in it is lead-specific.">
              <input id="b-es" value={active.example_subject} onChange={(e) => setActive({ example_subject: e.target.value })} placeholder="e.g. quick one Sarah" />
            </Field>
            {linkField("b-ee", "Example email", eeRef, active.example_email, (example_email) => setActive({ example_email }), {
              hint: "The AI imitates its structure, tone and offer, and preserves any embedded [text](url) links verbatim.",
              minHeight: 220,
            })}
          </>
        )}
        {linkField("b-sig", "Signature", sigRef, active.signature ?? "", (signature) => setActive({ signature }), {
          hint: "Auto-attached verbatim to every email sent from this campaign (overrides mailbox signature). Select words to embed links. The AI skips adding its own sign-off so this exact structure is preserved.",
          placeholder: "e.g.\nBest,\nMaaz Ahmad\n[GitHub](https://github.com/...) · [LinkedIn](https://linkedin.com/in/...)",
          minHeight: 90,
        })}
        <Field label="Rules / Must do (optional)" htmlFor="b-rules" hint="Required rules the AI must follow — overrides general style suggestions (e.g. tone, greeting style, proof angle, or formatting you want included).">
          <textarea id="b-rules" value={active.rules ?? ""} onChange={(e) => setActive({ rules: e.target.value })} style={{ minHeight: 84 }}
            placeholder={"e.g.\n- Start with Salam for GCC leads\n- Reference a specific Google review or active ad when available\n- End with a soft question asking to send a 45-sec demo"} />
        </Field>
        <Field label="Constraints / Don’t do (optional)" htmlFor="b-cons" hint="Hard rules the AI must obey — overrides general style suggestions (e.g. banned phrases, formatting, length, or patterns to avoid).">
          <textarea id="b-cons" value={active.constraints ?? ""} onChange={(e) => setActive({ constraints: e.target.value })} style={{ minHeight: 84 }}
            placeholder={"e.g.\n- Never use em-dashes (—)\n- Don't mention \"AI\" or \"LLM\"\n- Keep under 75 words\n- Never mention pricing or guarantees"} />
        </Field>
        <Field label="Model emails" hint="Optional: past emails that got good results.">
          <div className="stack" style={{ gap: 8 }}>
            {active.model_emails.map((m, i) => (
              <div key={i} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                <textarea value={m} aria-label={`Model email ${i + 1}`} onChange={(e) => setActive({ model_emails: active.model_emails.map((x, j) => (j === i ? e.target.value : x)) })} className="grow" />
                <Button variant="ghost" size="sm" icon="x" aria-label="Remove model email" onClick={() => setActive({ model_emails: active.model_emails.filter((_, j) => j !== i) })} />
              </div>
            ))}
            <div><Button size="sm" icon="plus" onClick={() => setActive({ model_emails: [...active.model_emails, ""] })}>Add model email</Button></div>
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

function AttachmentsCard({ campaignId, attachments, disabled, onChanged }: {
  campaignId: number; attachments: Attachment[]; disabled: boolean; onChanged: () => void;
}) {
  const { data: libData, reload: reloadLib } = useData<{ attachments: Attachment[] }>("/api/attachments");
  const [busy, setBusy] = useState(false);
  const [pickId, setPickId] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const attachedIds = new Set(attachments.map((a) => a.id));
  const available = (libData?.attachments ?? []).filter((a) => !attachedIds.has(a.id));

  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/attachments", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      await api(`/api/campaigns/${campaignId}/attachments`, { body: { attachmentId: data.attachment.id, includeInFollowups: false } });
      toast.success(`Attached ${file.name}`);
      await reloadLib();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function attachExisting(id: number) {
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaignId}/attachments`, { body: { attachmentId: id, includeInFollowups: false } });
      setPickId("");
      toast.success("Attachment added to campaign");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleFollowup(a: Attachment, includeInFollowups: boolean) {
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaignId}/attachments`, { body: { attachmentId: a.id, includeInFollowups } });
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function detach(a: Attachment) {
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaignId}/attachments`, { method: "DELETE", body: { attachmentId: a.id } });
      toast.success(`Removed ${a.name} from this campaign`);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Attachments</h3>
          <div className="card-sub">Sent with every first email in this campaign (max 10 MB per file). Saved files can be reused across campaigns.</div>
        </div>
        {busy && <Spinner />}
      </div>
      <div className="card-body stack">
        {attachments.length === 0 ? (
          <div className="muted small-text">No files attached to this campaign yet.</div>
        ) : (
          attachments.map((a) => (
            <div key={a.id} className="stack" style={{ gap: 6, paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row between" style={{ flexWrap: "nowrap" }}>
                <div style={{ minWidth: 0 }}>
                  <div className="cell-strong truncate">{a.name}</div>
                  <div className="muted small-text truncate">{a.filename} · {fmtSize(a.size_bytes)}</div>
                </div>
                <Button size="sm" variant="ghost" icon="x" aria-label={`Remove ${a.name}`} disabled={disabled || busy} onClick={() => void detach(a)} />
              </div>
              <label className="check-label small-text">
                <input type="checkbox" checked={Boolean(a.include_in_followups)} disabled={disabled || busy} onChange={(e) => void toggleFollowup(a, e.target.checked)} />
                Also attach to follow-ups
              </label>
            </div>
          ))
        )}
        <div className="row" style={{ gap: 8 }}>
          <input ref={fileRef} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <Button size="sm" icon="plus" disabled={disabled || busy} onClick={() => fileRef.current?.click()}>Upload & attach</Button>
          {available.length > 0 && (
            <>
              <select value={pickId} onChange={(e) => setPickId(e.target.value)} disabled={disabled || busy} style={{ flex: 1, minWidth: 140 }}>
                <option value="">Attach a saved file…</option>
                {available.map((a) => <option key={a.id} value={a.id}>{a.name} ({fmtSize(a.size_bytes)})</option>)}
              </select>
              {pickId && <Button size="sm" variant="primary" disabled={disabled || busy} onClick={() => void attachExisting(Number(pickId))}>Attach</Button>}
            </>
          )}
        </div>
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
