"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, fmtDate, fmtRel, plural, useData, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icons";
import { LinkInsertButton } from "@/components/LinkInsert";
import { FALLBACK_TIMEZONES, fmtLocalTime } from "@/lib/timezone";
import {
  Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, FitBadge, PageHeader, Segmented, SkeletonCards, Spinner, Tabs, toast,
} from "@/components/ui";

interface Entry {
  emailId: number; mailboxId: number; campaignId: number; campaignName: string; leadTab: string; leadOrg: string; leadName: string; toAddr: string;
  subject: string; sentAt: string; ageDays: number; lastChance: boolean; fit: string; rank: number | null; frozenUntil: string | null;
}
interface MailboxLineup {
  mailboxId: number; email: string; status: string; dailyLimit: number; followupShare: number;
  sentToday: number; followupsSentToday: number; pending: number; cut: number; entries: Entry[];
}
interface Followup {
  id: number; parent_email_id: number; campaign_id: number; campaign_name?: string | null; lead_org: string; lead_name: string; lead_location?: string; to_addr: string; subject: string; body: string;
  status: string; scheduled_at: string | null; sent_at: string | null; last_error: string | null; prepared: number;
  mailbox_email: string | null; parent_sent_at: string | null; parent_subject: string | null; parent_body: string | null; resolved_tz?: string | null; deferrals: number; frozen_until?: string | null;
}
interface Settings { prompt: string; windowStart: string; windowEnd: string }
interface Data { settings: Settings; mailboxes: MailboxLineup[]; removed: Entry[]; frozenLineup?: Entry[]; review: Followup[] }

type View = "lineup" | "review" | "scheduled" | "sent" | "frozen" | "removed" | "prompt";
type Act = (key: string, fn: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Pend = ReturnType<typeof usePending>;
type SendDay = "auto_tz" | "today" | "tomorrow" | "custom";
interface Custom { date: string; from: string; to: string }
/** what the confirm endpoint takes */
type When = { day: SendDay; fallbackTz?: string } & Partial<Custom>;
const DAY_KEY = "followups.sendDay";
const TIMES_KEY = "followups.customTimes";
const TZ_KEY = "followups.fallbackTz";
/** Pakistan-time calendar date, `days` from today */
const pktDate = (days = 0) => new Date(Date.now() + 5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const fmtPktDate = (d: string) => new Date(`${d}T12:00:00+05:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Karachi" });
const hmToMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
/** minutes since midnight, Pakistan time (UTC+5) */
const pktNowMin = () => { const d = new Date(); return (d.getUTCHours() * 60 + d.getUTCMinutes() + 300) % 1440; };

export default function FollowupsPage() {
  const [poll, setPoll] = useState<number | false>(false);
  const { data, error, reload } = useData<Data>("/api/followups", poll);
  const [view, setView] = useState<View>("lineup");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [sendDay, setSendDayState] = useState<SendDay>("auto_tz");
  const [fallbackTz, setFallbackTzState] = useState<string>("Asia/Karachi");
  const [custom, setCustomState] = useState<Custom>({ date: pktDate(1), from: "", to: "" });
  const [selLineup, setSelLineup] = useState<Set<number>>(new Set());
  const [selReview, setSelReview] = useState<Set<number>>(new Set());
  const [freezeUntil, setFreezeUntil] = useState<string>(pktDate(7));
  useEffect(() => {
    try {
      const d = localStorage.getItem(DAY_KEY);
      if (d === "auto_tz" || d === "today" || d === "tomorrow" || d === "custom") setSendDayState(d);
      const tz = localStorage.getItem(TZ_KEY);
      if (tz) setFallbackTzState(tz);
      const t = JSON.parse(localStorage.getItem(TIMES_KEY) ?? "null");
      if (t?.from && t?.to) setCustomState((c) => ({ ...c, from: t.from, to: t.to }));
    } catch { /* ignore */ }
  }, []);
  const setSendDay = (d: SendDay) => { setSendDayState(d); try { localStorage.setItem(DAY_KEY, d); } catch { /* ignore */ } };
  const setFallbackTz = (tz: string) => { setFallbackTzState(tz); try { localStorage.setItem(TZ_KEY, tz); } catch { /* ignore */ } };
  const setCustom = (c: Custom) => { setCustomState(c); try { localStorage.setItem(TIMES_KEY, JSON.stringify({ from: c.from, to: c.to })); } catch { /* ignore */ } };
  const pend = usePending();

  const todayPkt = pktDate();
  const isFrozen = (u: string | null | undefined) => !!u && u > todayPkt;
  const review = data?.review ?? [];
  const toReview = review.filter((f) => (f.status === "generating" || f.status === "draft") && !isFrozen(f.frozen_until));
  const frozenReview = review.filter((f) => (f.status === "generating" || f.status === "draft") && isFrozen(f.frozen_until));
  const frozenLineup = data?.frozenLineup ?? [];
  const frozenCount = frozenLineup.length + frozenReview.length;
  const waiting = review.filter((f) => f.status === "scheduled" || f.status === "sending");
  const sent = review.filter((f) => ["sent", "bounced", "failed"].includes(f.status));

  useEffect(() => {
    setPoll(review.some((f) => f.status === "generating" || f.status === "sending") ? 4000 : false);
  }, [review]);
  // forget local edits and selections for follow-ups no longer present
  useEffect(() => {
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => toReview.some((f) => f.id === Number(id) && f.status === "draft"))));
    const validLineup = new Set((data?.mailboxes ?? []).flatMap((m) => m.entries.map((e) => e.emailId)));
    const validReview = new Set(toReview.map((f) => f.id));
    setSelLineup((s) => new Set([...s].filter((id) => validLineup.has(id))));
    setSelReview((s) => new Set([...s].filter((id) => validReview.has(id))));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleLineup = (id: number) => setSelLineup((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleReview = (id: number) => setSelReview((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function freezeSelected(target: "lineup" | "review") {
    const ids = [...(target === "lineup" ? selLineup : selReview)];
    if (!ids.length) return;
    const ok = await act(`freeze:${target}`, () => api("/api/followups/freeze", { body: { action: "freeze", target, ids, until: freezeUntil } }),
      `Froze ${plural(ids.length, "follow-up")} until ${fmtPktDate(freezeUntil)}`);
    if (ok) {
      if (target === "lineup") setSelLineup(new Set());
      else setSelReview(new Set());
    }
  }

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

  const dirtyIds = toReview.filter((f) => edits[f.id] !== undefined && edits[f.id] !== f.body).map((f) => f.id);
  async function confirmAll() {
    const n = toReview.filter((f) => f.status === "draft" && (edits[f.id] ?? f.body).trim()).length;
    await act("confirmAll", async () => {
      for (const id of dirtyIds) await api(`/api/emails/${id}`, { method: "PATCH", body: { body: edits[id] } });
      await api("/api/followups/confirm", { body: { ids: "all", ...when } });
    }, `${plural(n, "follow-up")} confirmed for ${dayWord}`);
  }

  const w = data?.settings;
  // once today's window has ended, "today" already means tomorrow's window
  const todayOpen = w ? pktNowMin() < hmToMin(w.windowEnd) : true;
  const mode: SendDay = !todayOpen && sendDay === "today" ? "tomorrow" : sendDay;
  const cust: Custom = { date: custom.date < pktDate() ? pktDate() : custom.date, from: custom.from || w?.windowStart || "13:00", to: custom.to || w?.windowEnd || "22:00" };
  const customError = mode !== "custom" ? null
    : !cust.date || !cust.from || !cust.to ? "Pick a date and both times"
    : hmToMin(cust.to) <= hmToMin(cust.from) ? "The end time must be after the start time"
    : cust.date === pktDate() && hmToMin(cust.to) <= pktNowMin() + 5 ? "That time has already passed today"
    : null;
  const when: When = mode === "auto_tz" ? { day: "auto_tz", fallbackTz } : mode === "custom" ? { day: "custom", ...cust } : { day: mode };
  const dayWord = mode === "auto_tz" ? "lead 9–5 business hours" : mode === "custom" ? `${fmtPktDate(cust.date)}, ${cust.from}–${cust.to}` : mode === "tomorrow" ? "tomorrow" : "today";
  const lineupCount = data?.mailboxes.reduce((n, m) => n + m.entries.length, 0) ?? 0;

  return (
    <div>
      <PageHeader title="Follow-ups"
        subtitle={w ? <>First emails 3–7 days old with no reply get one follow-up. Drafted daily at 10:00, sent {w.windowStart}–{w.windowEnd} PKT.</> : "One follow-up per lead, 3–7 days after the first email."}
        actions={<Button icon="sparkle" pending={pend.is("prepare")} disabled={!data} onClick={() => act("prepare", () => api("/api/followups/prepare", { body: {} }), "Preparing follow-ups…")}>Prepare now</Button>} />
      <ErrorBar error={error} onRetry={() => void reload()} />
      {!data && !error && <SkeletonCards n={2} h={180} />}
      {data && w && (
        <>
          <Tabs value={view} onChange={setView} items={[
            { key: "lineup", label: "Line-up", count: lineupCount },
            { key: "review", label: "To review", count: toReview.length },
            { key: "scheduled", label: "Scheduled", count: waiting.length },
            { key: "sent", label: "Sent · 7 days", count: sent.length },
            { key: "frozen", label: "Frozen", count: frozenCount },
            { key: "removed", label: "Removed", count: data.removed.length },
            { key: "prompt", label: "Prompt & window" },
          ]} />

          {view === "lineup" && (
            <div className="stack">
              {selLineup.size > 0 && (
                <div className="card card-pad">
                  <div className="row between" style={{ gap: 12 }}>
                    <div className="row tight">
                      <strong>{plural(selLineup.size, "lead")} selected</strong>
                      <Button size="sm" variant="ghost" onClick={() => setSelLineup(new Set())}>Clear</Button>
                    </div>
                    <div className="row tight">
                      <label className="row tight small-text muted nowrap">
                        <span>Reappear on</span>
                        <input type="date" min={pktDate(1)} value={freezeUntil} onChange={(e) => setFreezeUntil(e.target.value)} style={{ padding: "4px 8px", fontSize: 12.5 }} />
                      </label>
                      <Button size="sm" variant="primary" icon="clock" pending={pend.is("freeze:lineup")} disabled={!freezeUntil || freezeUntil <= todayPkt} onClick={() => void freezeSelected("lineup")}>
                        Freeze selected ({selLineup.size})
                      </Button>
                    </div>
                  </div>
                </div>
              )}
              {data.mailboxes.map((m) => <LineupTable key={m.mailboxId} m={m} act={act} pend={pend} selected={selLineup} onToggle={toggleLineup} onToggleMany={(ids, checked) => setSelLineup((s) => { const n = new Set(s); ids.forEach((id) => checked ? n.add(id) : n.delete(id)); return n; })} />)}
              {data.mailboxes.length === 0 && <div className="card"><EmptyState icon="mail" title="No mailboxes" /></div>}
            </div>
          )}

          {view === "review" && (
            <>
              {toReview.length > 0 && (
                <div className="toolbar">
                  <label className="row tight small-text" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={toReview.length > 0 && toReview.every((f) => selReview.has(f.id))}
                      onChange={(e) => setSelReview(e.target.checked ? new Set(toReview.map((f) => f.id)) : new Set())} />
                    <span className="text-2">{plural(toReview.length, "follow-up")} to review{dirtyIds.length ? ` · ${dirtyIds.length} edited` : ""}</span>
                  </label>
                  <span className="grow" />
                  <span className="muted small-text">Send</span>
                  <Segmented label="Send" value={mode} onChange={setSendDay} items={[
                    { key: "auto_tz" as const, label: "Auto 9–5 (lead TZ)" },
                    ...(todayOpen ? [{ key: "today" as const, label: `Today, until ${w.windowEnd}` }] : []),
                    { key: "tomorrow" as const, label: `Tomorrow ${w.windowStart}–${w.windowEnd}` },
                    { key: "custom" as const, label: "Custom" },
                  ]} />
                  <Button variant="primary" icon="check" pending={pend.is("confirmAll")} disabled={!!customError || !toReview.some((f) => f.status === "draft" && (edits[f.id] ?? f.body).trim())} onClick={confirmAll}>
                    Confirm all{dirtyIds.length ? " (saves edits)" : ""}
                  </Button>
                </div>
              )}
              {selReview.size > 0 && (
                <div className="card card-pad mb-3">
                  <div className="row between" style={{ gap: 12 }}>
                    <div className="row tight">
                      <strong>{plural(selReview.size, "draft")} selected</strong>
                      <Button size="sm" variant="ghost" onClick={() => setSelReview(new Set())}>Clear</Button>
                    </div>
                    <div className="row tight">
                      <label className="row tight small-text muted nowrap">
                        <span>Reappear on</span>
                        <input type="date" min={pktDate(1)} value={freezeUntil} onChange={(e) => setFreezeUntil(e.target.value)} style={{ padding: "4px 8px", fontSize: 12.5 }} />
                      </label>
                      <Button size="sm" variant="primary" icon="clock" pending={pend.is("freeze:review")} disabled={!freezeUntil || freezeUntil <= todayPkt} onClick={() => void freezeSelected("review")}>
                        Freeze selected ({selReview.size})
                      </Button>
                    </div>
                  </div>
                </div>
              )}
              {toReview.length > 0 && mode === "auto_tz" && (
                <div className="card card-pad mb-3">
                  <div className="row between" style={{ gap: 12 }}>
                    <span className="small-text muted">
                      Each follow-up goes out at a random time between <strong>9:00 AM and 5:00 PM</strong> in the lead’s own state/country time zone (today if open, otherwise tomorrow).
                    </span>
                    <label className="row tight small-text muted nowrap">
                      <span>Fallback TZ:</span>
                      <select value={fallbackTz} onChange={(e) => setFallbackTz(e.target.value)} style={{ padding: "3px 8px", fontSize: 12.5 }}>
                        {FALLBACK_TIMEZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
              )}
              {toReview.length > 0 && mode === "custom" && (
                <div className="card card-pad mb-3">
                  <div className="row" style={{ alignItems: "flex-end" }}>
                    <div className="field" style={{ margin: 0 }}>
                      <label htmlFor="fu-date">Date</label>
                      <input id="fu-date" type="date" min={pktDate()} max={pktDate(14)} value={cust.date} onChange={(e) => setCustom({ ...cust, date: e.target.value })} />
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label htmlFor="fu-from">From</label>
                      <input id="fu-from" type="time" value={cust.from} onChange={(e) => setCustom({ ...cust, from: e.target.value })} />
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label htmlFor="fu-to">To</label>
                      <input id="fu-to" type="time" value={cust.to} onChange={(e) => setCustom({ ...cust, to: e.target.value })} />
                    </div>
                    <span className="muted small-text" style={{ paddingBottom: 8 }}>PKT</span>
                  </div>
                  <div className={`small-text mt-2 ${customError ? "" : "muted"}`} style={customError ? { color: "var(--bad)" } : undefined}>
                    {customError ?? `Confirmed follow-ups go out at random times between ${cust.from} and ${cust.to} on ${fmtPktDate(cust.date)}. Only this batch; your daily window (${w.windowStart}–${w.windowEnd}) is unchanged.`}
                  </div>
                </div>
              )}
              {toReview.map((f) => (
                <FollowupCard key={f.id} f={f} act={act} pend={pend} when={when} blocked={!!customError} dayWord={dayWord} body={edits[f.id] ?? f.body}
                  checked={selReview.has(f.id)} onToggle={() => toggleReview(f.id)}
                  onBody={(b) => setEdits((e) => ({ ...e, [f.id]: b }))} onSaved={() => setEdits(({ [f.id]: _, ...e }) => e)} />
              ))}
              {toReview.length === 0 && <div className="card"><EmptyState icon="check" title="Nothing to review">Drafted follow-ups appear here each morning, or when you press Prepare now.</EmptyState></div>}
            </>
          )}

          {view === "scheduled" && (
            waiting.length === 0 ? <div className="card"><EmptyState icon="clock" title="Nothing scheduled">Confirmed follow-ups wait here until their send time.</EmptyState></div> : (
              <>
                <p className="muted small-text">Confirmed follow-ups go out at random times in the sending window, or in the day and interval chosen when confirming. To move one, send it back to review and confirm it again. With a hard cap, extras move to the next day; unsent ones are cancelled when the first email turns 8 days old.</p>
                <div className="card table-card"><div className="table-scroll free">
                  <table>
                    <thead><tr><th>Lead</th><th>Mailbox</th><th>Send at</th><th>Message</th><th /></tr></thead>
                    <tbody>
                      {waiting.map((f) => (
                        <tr key={f.id}>
                          <td><div className="cell-strong">{f.lead_org}</div><div className="cell-sub">{f.lead_name} · {f.to_addr}</div></td>
                          <td className="small-text">{f.mailbox_email}</td>
                          <td className="small-text nowrap">
                            {fmtDate(f.scheduled_at)}
                            {f.scheduled_at && f.resolved_tz && (
                              <div className="muted" style={{ fontSize: 11 }} title={`${f.lead_location || ""} (${f.resolved_tz})`}>
                                {fmtLocalTime(f.scheduled_at, f.resolved_tz)}
                              </div>
                            )}
                            {f.deferrals > 0 && <div className="muted">moved ×{f.deferrals}</div>}
                          </td>
                          <td className="small-text text-2" style={{ whiteSpace: "pre-wrap", maxWidth: 520 }}>{f.body}</td>
                          <td>{f.status === "scheduled" ? <Button size="sm" icon="undo" pending={pend.is(`unconf:${f.id}`)} onClick={() => act(`unconf:${f.id}`, () => api(`/api/followups/${f.id}`, { body: { action: "unconfirm" } }), "Moved back to review")}>Back to review</Button> : <Badge value={f.status} />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div></div>
              </>
            )
          )}

          {view === "sent" && (
            sent.length === 0 ? <div className="card"><EmptyState icon="send" title="No follow-ups sent in the last 7 days" /></div> : (
              <div className="card table-card"><div className="table-scroll free">
                <table>
                  <thead><tr><th>Lead</th><th>Mailbox</th><th>Sent</th><th>Status</th><th>Message</th></tr></thead>
                  <tbody>
                    {sent.map((f) => (
                      <tr key={f.id}>
                        <td><div className="cell-strong">{f.lead_org}</div><div className="cell-sub">{f.lead_name} · {f.to_addr}</div></td>
                        <td className="small-text">{f.mailbox_email}</td>
                        <td className="small-text nowrap">{fmtDate(f.sent_at)}</td>
                        <td><Badge value={f.status} />{!f.prepared && <div className="muted small-text">manual</div>}{f.last_error && <div className="small-text text-bad">{f.last_error}</div>}</td>
                        <td className="small-text text-2" style={{ whiteSpace: "pre-wrap", maxWidth: 560 }}>{f.body}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div></div>
            )
          )}

          {view === "frozen" && (
            frozenCount === 0 ? <div className="card"><EmptyState icon="clock" title="Nothing frozen">Select follow-ups in Line-up or To review and freeze them until a future date.</EmptyState></div> : (
              <div className="stack">
                <p className="muted small-text">Frozen follow-ups stay paused (and won’t expire or use today’s follow-up quota) until their reappear date, when they automatically return to Line-up or To review.</p>
                <div className="card table-card"><div className="table-scroll free">
                  <table>
                    <thead><tr><th>Lead</th><th>Campaign</th><th>Type</th><th>Reappears on</th><th /></tr></thead>
                    <tbody>
                      {frozenReview.map((f) => (
                        <tr key={`rev:${f.id}`}>
                          <td><div className="cell-strong">{f.lead_org}</div><div className="cell-sub">{f.lead_name} · {f.to_addr} · {f.mailbox_email}</div></td>
                          <td className="small-text">{f.campaign_name || "—"}</td>
                          <td><span className="pill">To review</span></td>
                          <td className="small-text nowrap">{f.frozen_until ? fmtPktDate(f.frozen_until) : "—"}</td>
                          <td style={{ textAlign: "right" }}>
                            <Button size="sm" icon="undo" pending={pend.is(`unfreeze:r:${f.id}`)}
                              onClick={() => act(`unfreeze:r:${f.id}`, () => api("/api/followups/freeze", { body: { action: "unfreeze", target: "review", ids: [f.id] } }), "Unfrozen · back in To review")}>
                              Unfreeze now
                            </Button>
                          </td>
                        </tr>
                      ))}
                      {frozenLineup.map((e) => (
                        <tr key={`lu:${e.emailId}`}>
                          <td><div className="cell-strong">{e.leadOrg}</div><div className="cell-sub">{e.leadName} · {e.toAddr} · {e.leadTab}</div></td>
                          <td className="small-text">{e.campaignName || "—"}</td>
                          <td><span className="pill">Line-up</span></td>
                          <td className="small-text nowrap">{e.frozenUntil ? fmtPktDate(e.frozenUntil) : "—"}</td>
                          <td style={{ textAlign: "right" }}>
                            <Button size="sm" icon="undo" pending={pend.is(`unfreeze:l:${e.emailId}`)}
                              onClick={() => act(`unfreeze:l:${e.emailId}`, () => api("/api/followups/freeze", { body: { action: "unfreeze", target: "lineup", ids: [e.emailId] } }), "Unfrozen · back in Line-up")}>
                              Unfreeze now
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div></div>
              </div>
            )
          )}

          {view === "removed" && (
            data.removed.length === 0 ? <div className="card"><EmptyState icon="x" title="Nothing removed">Leads you remove from the line-up in the last 8 days show up here.</EmptyState></div> : (
              <div className="card table-card"><div className="table-scroll free">
                <table>
                  <thead><tr><th>Lead</th><th>Subject</th><th>First email</th><th /></tr></thead>
                  <tbody>
                    {data.removed.map((e) => (
                      <tr key={e.emailId}>
                        <td><div className="cell-strong">{e.leadOrg}</div><div className="cell-sub">{e.leadName} · {e.toAddr}</div></td>
                        <td className="small-text">{e.subject}</td>
                        <td className="small-text nowrap">{fmtDate(e.sentAt)} · {e.ageDays}d ago</td>
                        <td><Button size="sm" icon="undo" pending={pend.is(`restore:${e.emailId}`)} onClick={() => act(`restore:${e.emailId}`, () => api(`/api/followups/lineup/${e.emailId}`, { body: { action: "restore" } }), "Put back in the line-up")}>Put back</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div></div>
            )
          )}

          {view === "prompt" && <PromptEditor settings={w} act={act} pend={pend} />}
        </>
      )}
    </div>
  );
}

function LineupTable({ m, act, pend, selected, onToggle, onToggleMany }: { m: MailboxLineup; act: Act; pend: Pend; selected: Set<number>; onToggle: (id: number) => void; onToggleMany: (ids: number[], checked: boolean) => void }) {
  const busy = pend.any;
  const move = (e: Entry, action: "up" | "down" | "remove") => act(`move:${e.emailId}`, () => api(`/api/followups/lineup/${e.emailId}`, { body: { action } }), action === "remove" ? "Removed from follow-ups" : undefined);
  const manual = m.entries.some((e) => e.rank !== null);
  const drafts = Math.min(m.cut, m.entries.length);
  const allSelected = m.entries.length > 0 && m.entries.every((e) => selected.has(e.emailId));
  return (
    <div className="card">
      <div className="card-head">
        <div className="row tight" style={{ minWidth: 0, flexWrap: "nowrap" }}>
          <Avatar name={m.email} size={28} round />
          <div style={{ minWidth: 0 }}>
            <div className="row tight"><strong className="truncate">{m.email}</strong>{m.status !== "ok" && <Badge value={m.status} />}</div>
            <div className="card-sub">
              {m.sentToday}/{m.dailyLimit} sent today · follow-ups {m.followupsSentToday}/{m.followupShare} · {m.pending} drafted or confirmed · next run drafts {drafts}
            </div>
          </div>
        </div>
        <div className="row">
          {manual && <Button size="sm" icon="undo" pending={pend.is(`reset:${m.mailboxId}`)} disabled={busy} onClick={() => act(`reset:${m.mailboxId}`, () => api("/api/followups/reset", { body: { mailboxId: m.mailboxId } }), "Order reset")}>Reset order</Button>}
          <Button size="sm" icon="sparkle" pending={pend.is(`prep:${m.mailboxId}`)} disabled={busy || m.cut === 0 || m.entries.length === 0}
            onClick={() => act(`prep:${m.mailboxId}`, () => api("/api/followups/prepare", { body: { mailboxId: m.mailboxId } }), "Preparing follow-ups…")}>Prepare now</Button>
        </div>
      </div>
      {m.entries.length === 0 ? (
        <EmptyState icon="check" title="No first emails waiting for a follow-up" />
      ) : (
        <div className="table-scroll free">
          <table>
            <thead><tr>
              <th style={{ width: 28 }}><input type="checkbox" aria-label={`Select all in ${m.email}`} checked={allSelected} onChange={(e) => onToggleMany(m.entries.map((x) => x.emailId), e.target.checked)} /></th>
              <th className="num">#</th><th>Lead</th><th>Fit</th><th>Subject</th><th>First email</th><th aria-label="Actions" />
            </tr></thead>
            <tbody>
              {m.entries.map((e, i) => (
                <Fragment key={e.emailId}>
                  {i === m.cut && m.cut > 0 && <tr className="cut-label"><td colSpan={7}>Above this line: drafted at the next preparation · below: wait for a later day</td></tr>}
                  <tr>
                    <td><input type="checkbox" aria-label={`Select ${e.leadOrg || e.toAddr}`} checked={selected.has(e.emailId)} onChange={() => onToggle(e.emailId)} /></td>
                    <td className="num muted small-text">{i + 1}</td>
                    <td><div className="cell-strong">{e.leadOrg}</div><div className="cell-sub">{e.leadName} · {e.toAddr} · {e.campaignName || e.leadTab}</div></td>
                    <td><FitBadge fit={e.fit} /></td>
                    <td className="small-text text-2"><div className="truncate" style={{ maxWidth: 280 }}>{e.subject}</div></td>
                    <td className="small-text nowrap">{e.ageDays}d ago{e.lastChance && <> <span className="pill warn"><span className="dot" />Last chance</span></>}</td>
                    <td>
                      <div className="row tight" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                        {pend.is(`move:${e.emailId}`) && <Spinner />}
                        <Button size="sm" variant="ghost" icon="arrowUp" disabled={busy || i === 0} aria-label="Move up" onClick={() => move(e, "up")} />
                        <Button size="sm" variant="ghost" icon="arrowDown" disabled={busy || i === m.entries.length - 1} aria-label="Move down" onClick={() => move(e, "down")} />
                        <Button size="sm" variant="ghost" icon="x" disabled={busy} aria-label="Never follow up" title="Never follow up"
                          onClick={async () => { if (await confirmDialog({ title: `Never follow up ${e.leadName || e.toAddr}?`, body: "They leave the line-up. You can put them back from the Removed tab for 8 days.", confirmLabel: "Remove", tone: "danger" })) void move(e, "remove"); }} />
                      </div>
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {m.cut === 0 && m.entries.length > 0 && <div className="card-body muted small-text" style={{ borderTop: "1px solid var(--border)" }}>This mailbox’s follow-up share is used up for today; these wait for tomorrow.</div>}
    </div>
  );
}

function FollowupCard({ f, act, pend, when, blocked, dayWord, body, checked, onToggle, onBody, onSaved }: { f: Followup; act: Act; pend: Pend; when: When; blocked: boolean; dayWord: string; body: string; checked: boolean; onToggle: () => void; onBody: (b: string) => void; onSaved: () => void }) {
  const dirty = body !== f.body;
  const busy = ["save", "regen", "confirm", "discard", "remove"].some((k) => pend.is(`${k}:${f.id}`));
  const taRef = useRef<HTMLTextAreaElement>(null);
  const head = (
    <div className="row tight" style={{ minWidth: 0, flexWrap: "nowrap" }}>
      <input type="checkbox" aria-label={`Select ${f.lead_org || f.to_addr}`} checked={checked} onChange={onToggle} />
      <Avatar name={f.lead_org || f.to_addr} size={30} />
      <div style={{ minWidth: 0 }}>
        <div className="row tight"><strong className="truncate">{f.lead_org}</strong><span className="muted small-text truncate">· {f.lead_name} · {f.to_addr}</span></div>
        <div className="meta truncate">Re: {f.subject} · first email {fmtRel(f.parent_sent_at)} · from {f.mailbox_email}{f.campaign_name ? ` · ${f.campaign_name}` : ""}</div>
      </div>
    </div>
  );
  if (f.status === "generating") return <div className="email-card"><div className="row between">{head}<Badge value="generating" /></div></div>;
  return (
    <div className="email-card" aria-busy={busy || undefined}>
      <div className="row between" style={{ alignItems: "flex-start" }}>
        {head}
        <div className="row tight">
          <LinkInsertButton textareaRef={taRef} value={body} onChange={onBody} />
          {dirty && <span className="pill warn"><span className="dot" />Edited</span>}
        </div>
      </div>
      {f.parent_body && (
        <details className="mt-2" style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: "8px 10px" }}>
          <summary className="small-text muted" style={{ cursor: "pointer" }}>Original email{f.parent_subject ? ` · ${f.parent_subject}` : ""}</summary>
          <div className="email-body mt-2">{f.parent_body}</div>
        </details>
      )}
      {f.last_error && <div className="mt-2"><ErrorBar error={f.last_error} /></div>}
      <textarea ref={taRef} value={body} onChange={(e) => onBody(e.target.value)} style={{ minHeight: 120, marginTop: 10 }} aria-label={`Follow-up to ${f.lead_name}`} />
      <div className="row between mt-2">
        <div className="row">
          {f.prepared === 1 && <Button size="sm" icon="refresh" pending={pend.is(`regen:${f.id}`)} disabled={busy}
            onClick={async () => { if (!dirty || await confirmDialog({ title: "Regenerate?", body: "Your edits to this follow-up will be replaced.", confirmLabel: "Regenerate" })) { onSaved(); void act(`regen:${f.id}`, () => api(`/api/followups/${f.id}`, { body: { action: "regenerate" } }), "Regenerating…"); } }}>Regenerate</Button>}
          <Button size="sm" icon="undo" title="Back to the line-up" pending={pend.is(`discard:${f.id}`)} disabled={busy}
            onClick={() => { onSaved(); void act(`discard:${f.id}`, () => api(`/api/emails/${f.id}`, { method: "DELETE" }), "Discarded · back in the line-up"); }}>Discard</Button>
          <Button size="sm" variant="danger" icon="x" pending={pend.is(`remove:${f.id}`)} disabled={busy}
            onClick={async () => { if (await confirmDialog({ title: "Never follow up this lead?", confirmLabel: "Remove", tone: "danger" })) { onSaved(); void act(`remove:${f.id}`, () => api(`/api/followups/lineup/${f.parent_email_id}`, { body: { action: "remove" } }), "Removed from follow-ups"); } }}>Remove</Button>
        </div>
        <div className="row">
          {dirty && <Button size="sm" pending={pend.is(`save:${f.id}`)} disabled={busy} onClick={async () => { if (await act(`save:${f.id}`, () => api(`/api/emails/${f.id}`, { method: "PATCH", body: { body } }), "Edits saved")) onSaved(); }}>Save</Button>}
          <Button size="sm" variant="primary" icon="check" pending={pend.is(`confirm:${f.id}`)} disabled={!body.trim() || busy || blocked}
            onClick={async () => { if (await act(`confirm:${f.id}`, async () => { if (dirty) await api(`/api/emails/${f.id}`, { method: "PATCH", body: { body } }); await api("/api/followups/confirm", { body: { ids: [f.id], ...when } }); }, `Confirmed for ${dayWord} · ${f.lead_org}`)) onSaved(); }}>Confirm</Button>
        </div>
      </div>
    </div>
  );
}

function PromptEditor({ settings, act, pend }: { settings: Settings; act: Act; pend: Pend }) {
  const [s, setS] = useState(settings);
  useEffect(() => setS(settings), [settings]);
  const dirty = s.prompt !== settings.prompt || s.windowStart !== settings.windowStart || s.windowEnd !== settings.windowEnd;
  const timeOk = (t: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.trim());
  const valid = timeOk(s.windowStart) && timeOk(s.windowEnd);
  return (
    <div className="card">
      <div className="card-head"><div><h3>Follow-up prompt</h3><div className="card-sub">The AI sees only this prompt and the original email.</div></div></div>
      <div className="card-body">
        <Field label="Prompt" htmlFor="fu-p" hint={<>Fixed rules always apply underneath: no invented results, clients, numbers or case studies, and no facts that aren’t in the original email. <span className="num">{s.prompt.length}</span> characters.</>}>
          <textarea id="fu-p" className="mono" value={s.prompt} onChange={(e) => setS({ ...s, prompt: e.target.value })} style={{ minHeight: 220 }} />
        </Field>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <Field label="Sending window start (PKT)" htmlFor="fu-ws"><input id="fu-ws" className="narrow mono" value={s.windowStart} onChange={(e) => setS({ ...s, windowStart: e.target.value })} placeholder="13:00" /></Field>
          <Field label="Sending window end (PKT)" htmlFor="fu-we"><input id="fu-we" className="narrow mono" value={s.windowEnd} onChange={(e) => setS({ ...s, windowEnd: e.target.value })} placeholder="22:00" /></Field>
        </div>
        {!valid && <div className="small-text" style={{ color: "var(--warn)" }}>Use 24-hour times like 13:00.</div>}
        <div className="row mt-3">
          <Button variant="primary" pending={pend.is("prompt")} disabled={!dirty || !valid} onClick={() => act("prompt", () => api("/api/followups", { method: "PATCH", body: s }), "Prompt saved")}>Save</Button>
          {dirty && <Button variant="ghost" onClick={() => setS(settings)}>Undo changes</Button>}
          {!dirty && <span className="muted small-text row tight"><Icon name="check" size={14} />Saved</span>}
        </div>
      </div>
    </div>
  );
}
