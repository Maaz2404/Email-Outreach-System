"use client";
import { use, useEffect, useMemo, useState } from "react";
import { api, fmtDate, toLocalInput, useData } from "@/components/api";
import { Badge, ErrorBar, Modal } from "@/components/ui";

interface Campaign {
  id: number; name: string; method: "four_step" | "example"; personalisation: string; who_am_i: string; offer: string; cta: string;
  example_email: string; subject_guide: string; example_subject: string; model_emails: string[]; status: string; period_start: string | null; period_end: string | null;
}
interface Email {
  id: number; kind: "first" | "followup"; parent_email_id: number | null; lead_org: string; lead_name: string; to_addr: string;
  subject: string; body: string; status: string; scheduled_at: string | null; sent_at: string | null; last_error: string | null;
  mailbox_id: number | null; mailbox_email: string | null; replied: number; attempts: number; deferrals: number;
}
interface Detail { campaign: Campaign; mailboxIds: number[]; emails: Email[] }
interface Mailbox { id: number; email: string; label: string; status: string; last_error: string | null; campaigns: { id: number; name: string }[]; sent_today: number; daily_limit: number }

type View = "drafts" | "queue" | "sent";

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const url = `/api/campaigns/${id}`;
  const [poll, setPoll] = useState<number | false>(false);
  const { data, error, reload, setData } = useData<Detail>(url, poll);
  const { data: mbData, reload: reloadMb } = useData<{ mailboxes: Mailbox[] }>("/api/mailboxes");
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("drafts");

  const emails = data?.emails ?? [];
  const drafts = emails.filter((e) => e.status === "draft" || e.status === "generating");
  const queue = emails.filter((e) => ["confirmed", "scheduled", "sending"].includes(e.status));
  const sent = emails.filter((e) => ["sent", "bounced", "failed"].includes(e.status));

  useEffect(() => {
    const busy = emails.some((e) => e.status === "generating" || e.status === "sending") || data?.campaign.status === "running";
    setPoll(busy ? 5000 : false);
  }, [emails, data?.campaign.status]);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      setErr(null);
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (!data) return <div><ErrorBar error={error} />Loading…</div>;
  const c = data.campaign;

  return (
    <div>
      <div className="row between">
        <h1>{c.name} <Badge value={c.status} /></h1>
        <div className="row">
          {c.status === "running" && <button onClick={() => act(() => api(`${url}/state`, { body: { action: "pause" } }))}>Pause</button>}
          {c.status === "paused" && <button onClick={() => act(() => api(`${url}/state`, { body: { action: "resume" } }))}>Resume</button>}
          <button onClick={() => {
            const name = prompt("Name for the new campaign (copies this Drafting brief; Mailboxes and emails aren't copied):", `${c.name} (copy)`);
            if (name?.trim()) act(async () => { const { id } = await api<{ id: number }>("/api/campaigns", { body: { name, copyFrom: c.id } }); location.href = `/campaigns/${id}`; });
          }}>Copy to new campaign</button>
          {c.status !== "archived" && (
            <button className="danger" onClick={() => confirm("Archive this campaign? Its unsent first emails are cancelled. Follow-ups still go out.") && act(() => api(`${url}/state`, { body: { action: "archive" } }))}>Archive</button>
          )}
        </div>
      </div>
      <ErrorBar error={error || err} onClose={() => setErr(null)} />
      {c.period_end && <p className="muted">Send period: {fmtDate(c.period_start)} → {fmtDate(c.period_end)}</p>}

      <div className="grid2">
        <BriefEditor campaign={c} onSaved={(d) => setData(d)} onError={setErr} />
        <MailboxPicker campaignId={c.id} selected={data.mailboxIds} mailboxes={mbData?.mailboxes ?? []} disabled={c.status === "archived"}
          onChange={(ids) => act(async () => { setData(await api<Detail>(url, { method: "PATCH", body: { mailboxIds: ids } })); await reloadMb(); })}
          onReassign={(mid) => act(() => api(`${url}/reassign`, { body: { mailboxId: mid } }))} />
      </div>

      <div className="tabs">
        <button className={view === "drafts" ? "active" : ""} onClick={() => setView("drafts")}>Drafts ({drafts.length})</button>
        <button className={view === "queue" ? "active" : ""} onClick={() => setView("queue")}>Queue ({queue.length})</button>
        <button className={view === "sent" ? "active" : ""} onClick={() => setView("sent")}>Sent ({sent.length})</button>
      </div>

      {view === "drafts" && (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="muted">Add Drafts from the Leads page (select → Draft). Review, then confirm.</span>
            <span className="grow" />
            <button className="danger" disabled={drafts.length === 0}
              onClick={() => confirm(`Discard all ${drafts.length} Drafts in this campaign? This can't be undone.`) && act(() => api(`${url}/drafts`, { method: "DELETE" }))}>Discard all</button>
            <button className="primary" disabled={!drafts.some((d) => d.status === "draft" && d.body)}
              onClick={() => act(() => api(`${url}/confirm`, { body: {} }))}>Confirm all</button>
          </div>
          {drafts.map((e) => <DraftCard key={e.id} email={e} act={act} campaignUrl={url} />)}
          {drafts.length === 0 && <p className="muted">No drafts.</p>}
        </>
      )}

      {view === "queue" && (
        <>
          <Scheduler campaignUrl={url} count={queue.length} act={act} setErr={setErr} />
          <table>
            <thead><tr><th>Lead</th><th>To</th><th>Subject</th><th>Mailbox</th><th>Send at</th><th>Status</th><th /></tr></thead>
            <tbody>
              {queue.map((e) => (
                <tr key={e.id}>
                  <td>{e.lead_org}<div className="muted small-text">{e.lead_name}{e.kind === "followup" ? " · follow-up" : ""}</div></td>
                  <td className="small-text">{e.to_addr}</td>
                  <td className="small-text">{e.subject}</td>
                  <td className="small-text">{e.mailbox_email}</td>
                  <td className="small-text">{fmtDate(e.scheduled_at)}{e.deferrals > 0 && <div className="muted">moved by the daily limit ×{e.deferrals}</div>}{e.attempts > 0 && <div className="muted">retry {e.attempts}: {e.last_error}</div>}</td>
                  <td><Badge value={e.status} /></td>
                  <td>{e.kind === "first" && e.status !== "sending" && <button className="small" onClick={() => act(() => api(`/api/emails/${e.id}/unconfirm`, { body: {} }))}>Back to drafts</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {view === "sent" && <SentList emails={sent} all={emails} act={act} />}
    </div>
  );
}

function BriefEditor({ campaign, onSaved, onError }: { campaign: Campaign; onSaved: (d: Detail) => void; onError: (e: string) => void }) {
  const [b, setB] = useState(campaign);
  const [saved, setSaved] = useState(true);
  useEffect(() => { setB(campaign); setSaved(true); }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Campaign>) => { setB({ ...b, ...patch }); setSaved(false); };

  async function save() {
    try {
      const { name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject, model_emails } = b;
      onSaved(await api<Detail>(`/api/campaigns/${campaign.id}`, { method: "PATCH", body: { name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject, model_emails } }));
      setSaved(true);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <div className="panel">
      <div className="row between"><h3>Drafting brief</h3><button className="primary" disabled={saved} onClick={save}>{saved ? "Saved" : "Save brief"}</button></div>
      <label>Name</label>
      <input value={b.name} onChange={(e) => set({ name: e.target.value })} style={{ width: "100%" }} />
      <label>Method</label>
      <div className="row">
        <label className="inline"><input type="radio" checked={b.method === "four_step"} onChange={() => set({ method: "four_step" })} /> 4-step</label>
        <label className="inline"><input type="radio" checked={b.method === "example"} onChange={() => set({ method: "example" })} /> Example email</label>
      </div>
      {b.method === "four_step" ? (
        <>
          <label>Subject (optional: an exact subject, or guidance; blank = the LLM picks a short personal one)</label>
          <input value={b.subject_guide} onChange={(e) => set({ subject_guide: e.target.value })} placeholder='e.g. "quick one {first name}" or "their company name + a question"' style={{ width: "100%" }} />
          <label>1. Personalisation (guidance; the LLM gets the most freedom here and uses the Lead’s sheet data)</label>
          <textarea value={b.personalisation} onChange={(e) => set({ personalisation: e.target.value })} placeholder="e.g. open with their latest launch or post; Salam for Gulf leads" />
          <label>2. Who am I?</label>
          <textarea value={b.who_am_i} onChange={(e) => set({ who_am_i: e.target.value })} placeholder="Who you are + one specific result" />
          <label>3. Offer</label>
          <textarea value={b.offer} onChange={(e) => set({ offer: e.target.value })} placeholder="Observation + low-risk offer / guarantee" />
          <label>4. CTA</label>
          <textarea value={b.cta} onChange={(e) => set({ cta: e.target.value })} placeholder="One specific, easy ask" />
        </>
      ) : (
        <>
          <label>Example subject (optional: the LLM writes subjects in this style, or keeps it as is if nothing in it is lead-specific)</label>
          <input value={b.example_subject} onChange={(e) => set({ example_subject: e.target.value })} placeholder="e.g. quick one Sarah" style={{ width: "100%" }} />
          <label>Example email (the LLM imitates its structure, tone and offer)</label>
          <textarea value={b.example_email} onChange={(e) => set({ example_email: e.target.value })} style={{ minHeight: 200 }} />
        </>
      )}
      <label>Model emails (optional: past emails that got good results)</label>
      {b.model_emails.map((m, i) => (
        <div key={i} className="row" style={{ alignItems: "flex-start", marginBottom: 6 }}>
          <textarea value={m} onChange={(e) => set({ model_emails: b.model_emails.map((x, j) => (j === i ? e.target.value : x)) })} className="grow" />
          <button className="ghost danger" onClick={() => set({ model_emails: b.model_emails.filter((_, j) => j !== i) })} aria-label="Remove model email">✕</button>
        </div>
      ))}
      <button className="small" onClick={() => set({ model_emails: [...b.model_emails, ""] })}>+ Add model email</button>
    </div>
  );
}

function MailboxPicker({ campaignId, selected, mailboxes, disabled, onChange, onReassign }: {
  campaignId: number; selected: number[]; mailboxes: Mailbox[]; disabled: boolean; onChange: (ids: number[]) => void; onReassign: (id: number) => void;
}) {
  return (
    <div className="panel">
      <h3>Mailboxes</h3>
      <p className="muted small-text">Leads are split equally across the ticked Mailboxes. A Mailbox can serve several campaigns; its Daily limit is shared across all of them.</p>
      {mailboxes.length === 0 && <p>No Mailboxes yet. <a href="/mailboxes">Connect one</a>.</p>}
      {mailboxes.map((m) => {
        const elsewhere = m.campaigns.filter((x) => x.id !== campaignId).map((x) => x.name);
        const on = selected.includes(m.id);
        return (
          <div key={m.id} className="row" style={{ margin: "6px 0" }}>
            <label className="inline">
              <input type="checkbox" checked={on} disabled={disabled}
                onChange={() => onChange(on ? selected.filter((x) => x !== m.id) : [...selected, m.id])} />
              {m.email}
            </label>
            <Badge value={m.status} />
            <span className="muted small-text">{m.sent_today}/{m.daily_limit} today{elsewhere.length ? ` · also in ${elsewhere.join(", ")}` : ""}</span>
            {on && m.status === "error" && (
              <>
                <span className="small-text" style={{ color: "var(--bad)" }}>{m.last_error}</span>
                <button className="small" onClick={() => onReassign(m.id)}>Reassign its emails to other Mailboxes</button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DraftCard({ email, act, campaignUrl }: { email: Email; act: (fn: () => Promise<unknown>) => Promise<void>; campaignUrl: string }) {
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  useEffect(() => { setSubject(email.subject); setBody(email.body); }, [email.subject, email.body]);
  const dirty = subject !== email.subject || body !== email.body;
  if (email.status === "generating") {
    return <div className="email-card"><strong>{email.lead_org}</strong> <span className="muted">· {email.lead_name} · {email.to_addr}</span> <Badge value="generating" /></div>;
  }
  return (
    <div className="email-card">
      <div className="row between">
        <div><strong>{email.lead_org}</strong> <span className="muted">· {email.lead_name} · {email.to_addr}</span>{email.kind === "followup" && <> <Badge value="follow-up" /></>}</div>
        <div className="row">
          {dirty && <button className="small" onClick={() => act(() => api(`/api/emails/${email.id}`, { method: "PATCH", body: { subject, body } }))}>Save edits</button>}
          {email.kind === "first" && <button className="small" onClick={() => act(() => api(`/api/emails/${email.id}/regenerate`, { body: {} }))}>Regenerate</button>}
          <button className="small primary" disabled={!body || !subject}
            onClick={() => act(async () => { if (dirty) await api(`/api/emails/${email.id}`, { method: "PATCH", body: { subject, body } }); await api(`${campaignUrl}/confirm`, { body: { ids: [email.id] } }); })}>Confirm</button>
          <button className="small danger" onClick={() => act(() => api(`/api/emails/${email.id}`, { method: "DELETE" }))}>Discard</button>
        </div>
      </div>
      {email.last_error && <div className="error-bar" style={{ marginTop: 8 }}>{email.last_error}</div>}
      <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" style={{ width: "100%", margin: "8px 0 6px" }} />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 180 }} />
    </div>
  );
}

function Scheduler({ campaignUrl, count, act, setErr }: { campaignUrl: string; count: number; act: (fn: () => Promise<unknown>) => Promise<void>; setErr: (e: string | null) => void }) {
  const now = useMemo(() => new Date(), []);
  const [start, setStart] = useState(toLocalInput(new Date(now.getTime() + 5 * 60_000)));
  const [end, setEnd] = useState(toLocalInput(new Date(now.getTime() + 4 * 3600_000)));
  const [warnings, setWarnings] = useState<{ email: string; perDay: number; limit: number; others: number; hardCap: number | null }[] | null>(null);

  async function go(force: boolean) {
    const body = { start: new Date(start).toISOString(), end: new Date(end).toISOString(), force };
    try {
      const r = await api<{ applied: boolean; warnings: { email: string; perDay: number; limit: number; others: number; hardCap: number | null }[] }>(`${campaignUrl}/schedule`, { body });
      if (!r.applied) return setWarnings(r.warnings);
      setWarnings(null);
      await act(async () => {});
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="panel row">
      <span>Send all confirmed emails at random intervals between</span>
      <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
      <span>and</span>
      <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
      <button className="primary" disabled={count === 0} onClick={() => go(false)}>Schedule & start</button>
      <span className="muted small-text">Re-scheduling reshuffles every unsent email in this campaign.</span>
      {warnings && (
        <Modal title="High daily volume" onClose={() => setWarnings(null)}>
          {warnings.map((w) => <p key={w.email}><strong>{w.email}</strong> would need about <strong>{w.perDay}/day</strong>{w.others ? ` (including ${w.others} already queued from other campaigns)` : ""}, above its Daily limit of {w.limit}. {w.hardCap && w.perDay > w.hardCap
                ? <>Its Hard cap is {w.hardCap}, so anything past that moves to the following days and the campaign will finish after the period end.</>
                : <>{w.hardCap ? `Its Hard cap of ${w.hardCap} is above that` : "It has no Hard cap"}, so it will send that many. Extend the period or add Mailboxes to stay under.</>}</p>)}
          <div className="row"><button className="primary" onClick={() => go(true)}>Schedule anyway</button><button onClick={() => setWarnings(null)}>Change the period</button></div>
        </Modal>
      )}
    </div>
  );
}

function SentList({ emails, all, act }: { emails: Email[]; all: Email[]; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [fu, setFu] = useState<Email | null>(null);
  const [text, setText] = useState("");
  const firsts = emails.filter((e) => e.kind === "first" || !emails.some((p) => p.id === e.parent_email_id));
  const children = (id: number) => all.filter((e) => e.parent_email_id === id);

  function Thread({ e, depth }: { e: Email; depth: number }) {
    return (
      <>
        <div className="email-card" style={{ marginLeft: depth * 24 }}>
          <div className="row between">
            <div>
              <strong>{e.lead_org}</strong> <span className="muted">· {e.lead_name} · {e.to_addr}</span>{" "}
              <Badge value={e.status} /> {e.kind === "followup" && <Badge value="follow-up" />} {e.replied ? <span className="badge good">replied</span> : null}
            </div>
            <div className="row">
              <span className="meta">{e.mailbox_email} · {fmtDate(e.sent_at)}</span>
              {e.status === "sent" && <button className="small" onClick={() => { setFu(e); setText(""); }}>Follow-up</button>}
              {e.status === "failed" && <button className="small" onClick={() => act(() => api(`/api/emails/${e.id}/retry`, { body: {} }))}>Retry</button>}
            </div>
          </div>
          {e.last_error && e.status !== "sent" && <div className="muted small-text">{e.last_error}</div>}
          <details><summary className="small-text">{e.subject}</summary><div className="email-body">{e.body}</div></details>
        </div>
        {children(e.id).filter((c) => c.status !== "cancelled").map((c) => <Thread key={c.id} e={c} depth={depth + 1} />)}
      </>
    );
  }

  return (
    <>
      {firsts.map((e) => <Thread key={e.id} e={e} depth={0} />)}
      {emails.length === 0 && <p className="muted">Nothing sent yet.</p>}
      {fu && (
        <Modal title={`Follow-up to ${fu.lead_name || fu.to_addr}`} onClose={() => setFu(null)} wide>
          <p className="muted small-text">Sent as soon as the Daily limit allows from {fu.mailbox_email}, in the same thread. Ticks followup_sent on the sheet. A Lead gets only one Follow-up.</p>
          <details><summary className="small-text">Previous email</summary><div className="email-body">{fu.body}</div></details>
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 160, marginTop: 10 }} placeholder="Type the follow-up…" />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" disabled={!text.trim()} onClick={() => act(async () => { await api(`/api/emails/${fu.id}/followup`, { body: { body: text } }); setFu(null); })}>Send follow-up</button>
            <button onClick={() => setFu(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </>
  );
}
