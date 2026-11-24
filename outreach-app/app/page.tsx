"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { api, useData } from "@/components/api";
import { Badge, ErrorBar, Modal } from "@/components/ui";

interface Lead { row: number; key: string; fields: Record<string, string> }
interface LeadsResp { header: string[]; leads: Lead[]; app: Record<string, { status: string; campaign: string }>; tracking: string[] }
interface Campaign { id: number; name: string; status: string }
interface DraftResult { created: number; rejected: { key: string; name: string; reason: string }[] }

const TRACK_SHORT: Record<string, string> = {
  "LI request sent": "LI sent", request_accepted: "LI accepted", replied_back: "LI replied",
  email_sent: "Emailed", followup_sent: "Followed up", email_reply: "Email reply",
};
type SortKey = "org" | "contact" | "email" | "fit" | "location" | "campaign" | "added" | `t:${string}`;
type Sort = { key: SortKey; dir: "desc" | "asc" } | null;
const FIT_RANK: Record<string, number> = { Hot: 3, Warm: 2, Cold: 1 };
const isTrue = (v: string | undefined) => (v ?? "").toUpperCase() === "TRUE";
const hasEmail = (v: string | undefined) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v ?? "").trim());
/** Sheet dates are YYYY-MM-DD; anything unparseable sorts as missing. */
const dateNum = (v: string | undefined) => { const t = Date.parse((v ?? "").trim()); return isNaN(t) ? null : t; };
const STAGES: Record<string, string> = {
  "": "Any stage", not_emailed: "Not emailed", emailed_no_reply: "Emailed, no reply", followed_up: "Followed up",
  replied: "Replied (email)", li_sent: "LI request sent", li_accepted: "LI accepted", li_replied: "LI replied", untouched: "Not contacted at all",
};
function stageOk(stage: string, f: Record<string, string>): boolean {
  switch (stage) {
    case "not_emailed": return !isTrue(f.email_sent);
    case "emailed_no_reply": return isTrue(f.email_sent) && !isTrue(f.email_reply);
    case "followed_up": return isTrue(f.followup_sent);
    case "replied": return isTrue(f.email_reply);
    case "li_sent": return isTrue(f["LI request sent"]);
    case "li_accepted": return isTrue(f.request_accepted);
    case "li_replied": return isTrue(f.replied_back);
    case "untouched": return !["LI request sent", "email_sent"].some((c) => isTrue(f[c]));
    default: return true;
  }
}

const DETAIL_COLS = ["Company info", "Problems / signals", "Personalisation notes", "Fit reason", "Personal hook / common ground", "Email status", "Headcount", "Latest post", "Posted last 30d", "Sources"];

export default function LeadsPage() {
  const { data: tabsData, error: tabsError } = useData<{ tabs: { title: string }[] }>("/api/tabs");
  const [tab, setTab] = useState<string>("");
  const { data, error, loading, reload, setData } = useData<LeadsResp>(tab ? `/api/leads?tab=${encodeURIComponent(tab)}` : null);
  const [err, setErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [fit, setFit] = useState("");
  const [stage, setStage] = useState("");
  const [emailStatus, setEmailStatus] = useState("");
  const [campaignF, setCampaignF] = useState("");
  const [withEmail, setWithEmail] = useState(false);
  const [posted30, setPosted30] = useState(false);
  const [addedSince, setAddedSince] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [editing, setEditing] = useState<{ key: string; column: string; value: string } | null>(null);

  useEffect(() => {
    if (!tab && tabsData?.tabs.length) {
      const saved = typeof window !== "undefined" ? localStorage.getItem("leadTab") : null;
      setTab(tabsData.tabs.find((t) => t.title === saved)?.title ?? tabsData.tabs[0].title);
    }
  }, [tabsData, tab]);
  useEffect(() => {
    if (tab) localStorage.setItem("leadTab", tab);
    setSelected(new Set());
  }, [tab]);
  useEffect(() => {
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const emailStatuses = useMemo(() => [...new Set((data?.leads ?? []).map((l) => (l.fields["Email status"] ?? "").trim()).filter(Boolean))].sort(), [data]);
  const campaignNames = useMemo(() => [...new Set(Object.values(data?.app ?? {}).map((a) => a.campaign))].sort(), [data]);
  const filtersOn = !!(q || fit || stage || emailStatus || campaignF || withEmail || posted30 || addedSince);
  function clearAll() {
    setQ(""); setFit(""); setStage(""); setEmailStatus(""); setCampaignF(""); setWithEmail(false); setPosted30(false); setAddedSince(""); setSort(null);
  }

  const visible = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const since = addedSince ? Date.parse(addedSince) : null;
    const rows = data.leads.filter((l) => {
      const f = l.fields;
      const app = data.app[l.key];
      if (fit === "none" ? FIT_RANK[f.Fit] : fit && f.Fit !== fit) return false;
      if (!stageOk(stage, f)) return false;
      if (emailStatus && (f["Email status"] ?? "").trim() !== emailStatus) return false;
      if (campaignF === "none" ? app : campaignF === "any" ? !app : campaignF && app?.campaign !== campaignF) return false;
      if (withEmail && !hasEmail(f["Email (person)"])) return false;
      if (posted30 && (f["Posted last 30d"] ?? "").trim().toLowerCase() !== "yes") return false;
      if (since !== null) { const d = dateNum(f["Date added"]); if (d === null || d < since) return false; }
      if (!needle) return true;
      return ["Organization", "Contact", "Email (person)", "Location", "Job title", "Company info", "Problems / signals"].some((c) => (f[c] ?? "").toLowerCase().includes(needle));
    });
    if (!sort) return rows;
    // blanks always sink to the bottom, whichever direction
    const val = (l: Lead): string | number | null => {
      const f = l.fields;
      const k = sort.key;
      if (k === "fit") return FIT_RANK[f.Fit] ?? null;
      if (k === "added") return dateNum(f["Date added"]);
      if (k === "campaign") return data.app[l.key]?.campaign ?? null;
      if (k.startsWith("t:")) return isTrue(f[k.slice(2)]) ? 1 : 0;
      const col = ({ org: "Organization", contact: "Contact", email: "Email (person)", location: "Location" } as Record<string, string>)[k];
      const v = (f[col] ?? "").trim();
      return v && !/^(not found|not checked)$/i.test(v) ? v.toLowerCase() : null;
    };
    const m = sort.dir === "asc" ? 1 : -1;
    return rows
      .map((l, i) => ({ l, i, v: val(l) }))
      .sort((a, b) => {
        if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
        const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v));
        return c * m || a.i - b.i;
      })
      .map((x) => x.l);
  }, [data, q, fit, stage, emailStatus, campaignF, withEmail, posted30, addedSince, sort]);

  /** Click cycles: descending, ascending, then back to sheet order. */
  function cycleSort(key: SortKey) {
    setSort((s) => (s?.key !== key ? { key, dir: "desc" } : s.dir === "desc" ? { key, dir: "asc" } : null));
  }
  const sortTh = (k: SortKey, label: React.ReactNode, title?: string) => {
    const on = sort?.key === k;
    return (
      <th key={k} title={title ?? "Click to sort"} className="sortable" onClick={() => cycleSort(k)} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}>
        {label}<span className="sort-arrow">{on ? (sort!.dir === "desc" ? " ▼" : " ▲") : ""}</span>
      </th>
    );
  };

  function toggleRow(i: number, shift: boolean) {
    const next = new Set(selected);
    const key = visible[i].key;
    if (shift && lastClicked !== null) {
      const [a, b] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
      const on = !selected.has(key);
      for (let j = a; j <= b; j++) on ? next.add(visible[j].key) : next.delete(visible[j].key);
    } else next.has(key) ? next.delete(key) : next.add(key);
    setSelected(next);
    setLastClicked(i);
  }

  async function writeCell(lead: Lead, column: string, value: string | boolean) {
    const prev = lead.fields[column];
    const shown = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
    setData((d) => d && { ...d, leads: d.leads.map((l) => (l.key === lead.key ? { ...l, fields: { ...l.fields, [column]: shown } } : l)) });
    try {
      const r = await api<{ row: number }>("/api/leads", { method: "PATCH", body: { tab, key: lead.key, row: lead.row, column, value } });
      if (r.row !== lead.row) void reload(`/api/leads?tab=${encodeURIComponent(tab)}&refresh=1`);
    } catch (e) {
      setErr((e as Error).message);
      setData((d) => d && { ...d, leads: d.leads.map((l) => (l.key === lead.key ? { ...l, fields: { ...l.fields, [column]: prev } } : l)) });
    }
  }

  const [deleting, setDeleting] = useState(false);
  async function deleteSelected() {
    if (!data || selected.size === 0) return;
    const leads = data.leads.filter((l) => selected.has(l.key));
    const emailed = leads.filter((l) => isTrue(l.fields.email_sent) || data.app[l.key]).length;
    const names = leads.slice(0, 5).map((l) => `${l.fields.Contact || "?"} (${l.fields.Organization || "?"})`).join(", ");
    const msg = `Delete ${leads.length} Lead${leads.length === 1 ? "" : "s"} from the "${tab}" tab of the Google Sheet?\n\n${names}${leads.length > 5 ? ", …" : ""}\n\n` +
      `The rows are copied to the "Deleted leads" tab first, so you can restore them by hand.` +
      (emailed ? `\n${emailed} of them are emailed or in a campaign: their unsent emails are cancelled; sent history stays.` : "");
    if (!confirm(msg)) return;
    setDeleting(true);
    try {
      const r = await api<{ deleted: number; missing: string[]; cancelled: number }>("/api/leads", { method: "DELETE", body: { tab, keys: [...selected] } });
      setSelected(new Set());
      await reload(`/api/leads?tab=${encodeURIComponent(tab)}&refresh=1`);
      if (r.missing.length) setErr(`${r.deleted} deleted; ${r.missing.length} were no longer in the sheet.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  async function newList() {
    const title = prompt("Name of the new Lead list (a new tab with the standard header):");
    if (!title) return;
    try {
      await api("/api/tabs", { body: { title } });
      location.reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const tracking = data?.tracking ?? [];
  const allVisibleSelected = visible.length > 0 && visible.every((l) => selected.has(l.key));

  return (
    <div>
      <div className="row between">
        <h1>Leads</h1>
        <div className="row">
          <select value={tab} onChange={(e) => setTab(e.target.value)} aria-label="Lead list">
            {tabsData?.tabs.map((t) => <option key={t.title}>{t.title}</option>)}
          </select>
          <button onClick={() => reload(`/api/leads?tab=${encodeURIComponent(tab)}&refresh=1`)} disabled={!tab || loading}>{loading ? "Loading…" : "Refresh"}</button>
          <button onClick={newList}>New Lead list</button>
        </div>
      </div>
      <ErrorBar error={tabsError || error || err} onClose={err ? () => setErr(null) : undefined} />

      <div className="row" style={{ marginBottom: 10 }}>
        <input placeholder="Search org, contact, email, location, signals…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 260 }} />
        <select value={fit} onChange={(e) => setFit(e.target.value)} aria-label="Fit">
          <option value="">Any fit</option><option>Hot</option><option>Warm</option><option>Cold</option><option value="none">No fit set</option>
        </select>
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
          {Object.entries(STAGES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <select value={emailStatus} onChange={(e) => setEmailStatus(e.target.value)} aria-label="Email status">
          <option value="">Any email status</option>
          {emailStatuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={campaignF} onChange={(e) => setCampaignF(e.target.value)} aria-label="Campaign">
          <option value="">Any campaign</option><option value="none">Not in a campaign</option><option value="any">In any campaign</option>
          {campaignNames.map((c) => <option key={c} value={c}>In: {c}</option>)}
        </select>
        <label className="inline" title="Has a usable address in Email (person)"><input type="checkbox" checked={withEmail} onChange={(e) => setWithEmail(e.target.checked)} /> Has email</label>
        <label className="inline"><input type="checkbox" checked={posted30} onChange={(e) => setPosted30(e.target.checked)} /> Posted last 30d</label>
        <label className="inline small-text">Added since <input type="date" value={addedSince} onChange={(e) => setAddedSince(e.target.value)} /></label>
        {(filtersOn || sort) && <button className="ghost small" onClick={clearAll}>Clear filters &amp; sort</button>}
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="grow" />
        <span className="muted">{visible.length} shown · {selected.size} selected</span>
        <button className="danger" disabled={selected.size === 0 || deleting} onClick={deleteSelected}>{deleting ? "Deleting…" : `Delete ${selected.size || ""}`}</button>
        <button className="primary" disabled={selected.size === 0} onClick={() => setDraftOpen(true)}>Draft {selected.size || ""}</button>
      </div>

      {data && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="check">
                  <input type="checkbox" checked={allVisibleSelected} aria-label="Select all"
                    onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(visible.map((l) => l.key)))} />
                </th>
                {sortTh("org", "Organization")}{sortTh("contact", "Contact")}{sortTh("email", "Email")}<th>LinkedIn</th>
                {sortTh("fit", "Fit", "Sort by Fit: Hot, Warm, Cold")}{sortTh("location", "Location")}
                {sortTh("added", "Added", "Sort by Date added")}{sortTh("campaign", "Campaign")}
                {tracking.map((t) => sortTh(`t:${t}`, TRACK_SHORT[t] ?? t, `${t}: click to sort ticked first`))}
              </tr>
            </thead>
            <tbody>
              {visible.map((l, i) => {
                const f = l.fields;
                const app = data.app[l.key];
                return (
                  <Fragment key={l.key + l.row}>
                    <tr className={`clickable ${selected.has(l.key) ? "selected" : ""}`}
                      onClick={() => setExpanded(expanded === l.key ? null : l.key)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (!selected.has(l.key)) setSelected(new Set([l.key]));
                        setMenu({ x: e.clientX, y: e.clientY });
                      }}>
                      <td className="check" onClick={(e) => { e.stopPropagation(); toggleRow(i, e.shiftKey); }}>
                        <input type="checkbox" readOnly checked={selected.has(l.key)} aria-label={`Select ${f.Contact}`} />
                      </td>
                      <td><strong>{f.Organization}</strong><div className="muted small-text">{f["Job title"]}</div></td>
                      <td>{f.Contact}</td>
                      <td onClick={(e) => { e.stopPropagation(); setEditing({ key: l.key, column: "Email (person)", value: f["Email (person)"] ?? "" }); }} title="Click to edit">
                        <span className={f["Email (person)"] && f["Email (person)"].includes("@") ? "" : "muted"}>{f["Email (person)"] || "—"}</span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {/linkedin\.com\/in\//i.test(f["LinkedIn (person)"] ?? "") ? <a href={f["LinkedIn (person)"]} target="_blank" rel="noreferrer">profile ↗</a> : <span className="muted">{f["LinkedIn (person)"] || "—"}</span>}{" "}
                        <button className="ghost small" onClick={() => setEditing({ key: l.key, column: "LinkedIn (person)", value: f["LinkedIn (person)"] ?? "" })} aria-label="Edit LinkedIn">✎</button>
                      </td>
                      <td>{f.Fit && <span className={`badge ${f.Fit === "Hot" ? "good" : f.Fit === "Warm" ? "warn" : "muted"}`}>{f.Fit}</span>}</td>
                      <td className="small-text">{f.Location}</td>
                      <td className="small-text muted">{f["Date added"]}</td>
                      <td className="small-text">{app ? <>{app.campaign} <Badge value={app.status} /></> : ""}</td>
                      {tracking.map((t) => (
                        <td key={t} className="check" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={(f[t] ?? "").toUpperCase() === "TRUE"} aria-label={t}
                            onChange={(e) => writeCell(l, t, e.target.checked)} />
                        </td>
                      ))}
                    </tr>
                    {expanded === l.key && (
                      <tr className="details">
                        <td />
                        <td colSpan={8 + tracking.length}>
                          <dl>
                            {DETAIL_COLS.filter((c) => f[c]).map((c) => (
                              <Fragment key={c}><dt>{c}</dt><dd>{f[c]}</dd></Fragment>
                            ))}
                            <dt>Sheet row</dt><dd>{l.row}</dd>
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {menu && (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setMenu(null); setDraftOpen(true); }}>Draft {selected.size} selected into a campaign…</button>
          <button onClick={() => { setMenu(null); void deleteSelected(); }}>Delete {selected.size} selected from the sheet…</button>
          <button onClick={() => { setMenu(null); setSelected(new Set()); }}>Clear selection</button>
        </div>
      )}

      {editing && data && (
        <EditCell editing={editing} onClose={() => setEditing(null)}
          onSave={async (v) => {
            const lead = data.leads.find((l) => l.key === editing.key)!;
            setEditing(null);
            await writeCell(lead, editing.column, v);
          }} />
      )}

      {draftOpen && <DraftDialog tab={tab} keys={[...selected]} onClose={() => setDraftOpen(false)}
        onDone={() => { setSelected(new Set()); void reload(); }} />}
    </div>
  );
}

function EditCell({ editing, onClose, onSave }: { editing: { column: string; value: string }; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(editing.value);
  return (
    <Modal title={`Edit ${editing.column}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
        <input autoFocus value={v} onChange={(e) => setV(e.target.value)} style={{ width: "100%" }} />
        <p className="muted small-text">Saved straight to the sheet. Use “Not found” when there is none.</p>
        <div className="row"><button className="primary" type="submit">Save</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

function DraftDialog({ tab, keys, onClose, onDone }: { tab: string; keys: string[]; onClose: () => void; onDone: () => void }) {
  const { data } = useData<{ campaigns: Campaign[] }>("/api/campaigns");
  const campaigns = (data?.campaigns ?? []).filter((c) => c.status !== "archived");
  const [cid, setCid] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<DraftResult | null>(null);
  useEffect(() => { if (cid === null && campaigns.length) setCid(campaigns[0].id); }, [campaigns, cid]);

  async function go() {
    if (!cid) return;
    setBusy(true);
    try {
      setResult(await api<DraftResult>(`/api/campaigns/${cid}/draft`, { body: { tab, keys } }));
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Draft ${keys.length} lead${keys.length === 1 ? "" : "s"}`} onClose={onClose}>
      <ErrorBar error={err} />
      {!result ? (
        <>
          {campaigns.length === 0 ? (
            <p>No campaigns yet. <a href="/campaigns">Create one</a> first: the Drafting brief lives on the campaign.</p>
          ) : (
            <>
              <label>Campaign (its Drafting brief is used)</label>
              <select value={cid ?? ""} onChange={(e) => setCid(Number(e.target.value))} style={{ width: "100%" }}>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
              </select>
              <p className="muted small-text">Leads without a valid email, already emailed, suppressed or already in a campaign are rejected automatically.</p>
              <div className="row"><button className="primary" disabled={busy} onClick={go}>{busy ? "Starting…" : "Draft"}</button></div>
            </>
          )}
        </>
      ) : (
        <>
          <p><strong>{result.created}</strong> draft{result.created === 1 ? "" : "s"} being written. <a href={`/campaigns/${cid}`}>Open the campaign →</a></p>
          {result.rejected.length > 0 && (
            <>
              <p className="muted">Rejected ({result.rejected.length}):</p>
              <table><tbody>{result.rejected.map((r) => <tr key={r.key}><td>{r.name}</td><td className="muted">{r.reason}</td></tr>)}</tbody></table>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
