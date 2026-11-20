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
const DETAIL_COLS = ["Company info", "Problems / signals", "Personalisation notes", "Fit reason", "Personal hook / common ground", "Email status", "Headcount", "Latest post", "Date added", "Sources"];

export default function LeadsPage() {
  const { data: tabsData, error: tabsError } = useData<{ tabs: { title: string }[] }>("/api/tabs");
  const [tab, setTab] = useState<string>("");
  const { data, error, loading, reload, setData } = useData<LeadsResp>(tab ? `/api/leads?tab=${encodeURIComponent(tab)}` : null);
  const [err, setErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hideEmailed, setHideEmailed] = useState(false);
  const [fit, setFit] = useState("");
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

  const visible = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.leads.filter((l) => {
      if (hideEmailed && l.fields.email_sent?.toUpperCase() === "TRUE") return false;
      if (fit && l.fields.Fit !== fit) return false;
      if (!needle) return true;
      return ["Organization", "Contact", "Email (person)", "Location", "Job title"].some((c) => (l.fields[c] ?? "").toLowerCase().includes(needle));
    });
  }, [data, q, hideEmailed, fit]);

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
        <input placeholder="Search org, contact, email, location…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
        <select value={fit} onChange={(e) => setFit(e.target.value)} aria-label="Fit">
          <option value="">Any fit</option><option>Hot</option><option>Warm</option><option>Cold</option>
        </select>
        <label className="inline"><input type="checkbox" checked={hideEmailed} onChange={(e) => setHideEmailed(e.target.checked)} /> Hide emailed</label>
        <span className="grow" />
        <span className="muted">{visible.length} shown · {selected.size} selected</span>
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
                <th>Organization</th><th>Contact</th><th>Email</th><th>LinkedIn</th><th>Fit</th><th>Location</th><th>Campaign</th>
                {tracking.map((t) => <th key={t} title={t}>{TRACK_SHORT[t] ?? t}</th>)}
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
                        <td colSpan={7 + tracking.length}>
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
