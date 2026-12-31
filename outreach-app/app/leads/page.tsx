"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, plural, useData, useMedia, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icons";
import {
  Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, FitBadge, MenuList, Modal, PageHeader, Popover,
  promptDialog, Segmented, SkeletonRows, Stat, toast,
} from "@/components/ui";

interface Lead { row: number; key: string; fields: Record<string, string> }
interface LeadsResp { header: string[]; leads: Lead[]; app: Record<string, { status: string; campaign: string }>; tracking: string[] }
interface Campaign { id: number; name: string; status: string }
interface DraftResult { created: number; rejected: { key: string; name: string; reason: string }[] }

const TRACK_SHORT: Record<string, string> = {
  "LI request sent": "LinkedIn request sent", request_accepted: "LinkedIn request accepted", replied_back: "Replied on LinkedIn",
  email_sent: "Emailed", followup_sent: "Followed up", email_reply: "Replied by email",
};
const LI_COLS = ["LI request sent", "request_accepted", "replied_back"];
const PROGRESS_RANK: Record<string, number> = { "LI request sent": 1, request_accepted: 2, replied_back: 3, email_sent: 4, followup_sent: 5, email_reply: 6 };
type SortKey = "org" | "email" | "fit" | "location" | "campaign" | "added" | "progress";
type Sort = { key: SortKey; dir: "desc" | "asc" } | null;
type FitF = "" | "Hot" | "Warm" | "Cold" | "none";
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
const DETAIL_SECTIONS: [string, string][] = [
  ["Company info", "Company"], ["Problems / signals", "Problems & signals"], ["Personalisation notes", "Personalisation"],
  ["Personal hook / common ground", "Personal hook"], ["Fit reason", "Why this fit"],
];

function emailIcon(status: string | undefined, email: string | undefined) {
  if (!hasEmail(email)) return <span className="email-ico none" title="No email">–</span>;
  const s = (status ?? "").toLowerCase();
  if (s.startsWith("verified") || s.startsWith("published")) return <span className="email-ico good" title={status}>✓</span>;
  if (s.startsWith("pattern")) return <span className="email-ico ok" title={status}>~</span>;
  return <span className="email-ico weak" title={status || "Unverified"}>?</span>;
}

export default function LeadsPage() {
  const { data: tabsData, error: tabsError, reload: reloadTabs } = useData<{ tabs: { title: string }[] }>("/api/tabs");
  const [tab, setTab] = useState<string>("");
  const leadsUrl = tab ? `/api/leads?tab=${encodeURIComponent(tab)}` : null;
  const { data, error, loading, reload, setData } = useData<LeadsResp>(leadsUrl);
  const pend = usePending();
  const [err, setErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [fit, setFit] = useState<FitF>("");
  const [stage, setStage] = useState("");
  const [emailStatus, setEmailStatus] = useState("");
  const [campaignF, setCampaignF] = useState("");
  const [withEmail, setWithEmail] = useState(false);
  const [posted30, setPosted30] = useState(false);
  const [noLiContact, setNoLiContact] = useState(false);
  const [addedSince, setAddedSince] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [filterEl, setFilterEl] = useState<HTMLElement | null>(null);
  const [track, setTrack] = useState<{ el: HTMLElement; key: string } | null>(null);
  const [bulkTrack, setBulkTrack] = useState<HTMLElement | { x: number; y: number } | null>(null);
  const [draftKeys, setDraftKeys] = useState<string[] | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const narrow = useMedia("(max-width: 720px)");

  useEffect(() => {
    if (!tab && tabsData?.tabs.length) {
      let saved: string | null = null;
      try { saved = localStorage.getItem("leadTab"); } catch {}
      setTab(tabsData.tabs.find((t) => t.title === saved)?.title ?? tabsData.tabs[0].title);
    }
  }, [tabsData, tab]);
  useEffect(() => {
    if (tab) try { localStorage.setItem("leadTab", tab); } catch {}
    setSelected(new Set());
    setBulkTrack(null);
    setOpen(null);
  }, [tab]);
  useEffect(() => {
    if (selected.size === 0) setBulkTrack(null);
  }, [selected.size]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const emailStatuses = useMemo(() => [...new Set((data?.leads ?? []).map((l) => (l.fields["Email status"] ?? "").trim()).filter(Boolean))].sort(), [data]);
  const campaignNames = useMemo(() => [...new Set(Object.values(data?.app ?? {}).map((a) => a.campaign))].sort(), [data]);
  const popFilters = [stage, emailStatus, campaignF, withEmail, posted30, noLiContact, addedSince].filter(Boolean).length;
  const filtersOn = !!(q || fit || popFilters);
  function clearAll() {
    setQ(""); setFit(""); setStage(""); setEmailStatus(""); setCampaignF(""); setWithEmail(false); setPosted30(false); setNoLiContact(false); setAddedSince(""); setSort(null);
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
      if (noLiContact && LI_COLS.some((c) => isTrue(f[c]))) return false;
      if (since !== null) { const d = dateNum(f["Date added"]); if (d === null || d < since) return false; }
      if (!needle) return true;
      return ["Organization", "Contact", "Email (person)", "Location", "Job title", "Company info", "Problems / signals", "Relevance Badge", "Remote Policy", "Source"].some((c) => (f[c] ?? "").toLowerCase().includes(needle));
    });
    if (!sort) return rows;
    // blanks always sink to the bottom, whichever direction
    const val = (l: Lead): string | number | null => {
      const f = l.fields;
      const k = sort.key;
      if (k === "fit") return FIT_RANK[f.Fit] ?? null;
      if (k === "added") return dateNum(f["Date added"]);
      if (k === "campaign") return data.app[l.key]?.campaign ?? null;
      if (k === "progress") return Math.max(0, ...data.tracking.filter((t) => isTrue(f[t])).map((t) => PROGRESS_RANK[t] ?? 0));
      const col = ({ org: "Organization", email: "Email (person)", location: "Location" } as Record<string, string>)[k];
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
  }, [data, q, fit, stage, emailStatus, campaignF, withEmail, posted30, noLiContact, addedSince, sort]);
  useEffect(() => setLastClicked(null), [visible]);

  const counts = useMemo(() => {
    const ls = data?.leads ?? [];
    return {
      total: ls.length,
      hot: ls.filter((l) => l.fields.Fit === "Hot").length,
      withEmail: ls.filter((l) => hasEmail(l.fields["Email (person)"])).length,
      emailed: ls.filter((l) => isTrue(l.fields.email_sent)).length,
      replied: ls.filter((l) => isTrue(l.fields.email_reply) || isTrue(l.fields.replied_back)).length,
    };
  }, [data]);

  /** Click cycles: descending, ascending, then back to sheet order. */
  function cycleSort(key: SortKey) {
    setSort((s) => (s?.key !== key ? { key, dir: "desc" } : s.dir === "desc" ? { key, dir: "asc" } : null));
  }
  const sortTh = (k: SortKey, label: string, title?: string) => {
    const on = sort?.key === k;
    return (
      <th aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button className={`sort ${on ? "on" : ""}`} onClick={() => cycleSort(k)} title={title ?? `Sort by ${label}`}>
          {label}<Icon className="arrow" name={on && sort!.dir === "asc" ? "arrowUp" : "arrowDown"} size={12} />
        </button>
      </th>
    );
  };

  function toggleRow(i: number, shift: boolean) {
    const next = new Set(selected);
    const key = visible[i].key;
    if (shift && lastClicked !== null && visible[lastClicked]) {
      const [a, b] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
      const on = !selected.has(key);
      for (let j = a; j <= b; j++) on ? next.add(visible[j].key) : next.delete(visible[j].key);
    } else next.has(key) ? next.delete(key) : next.add(key);
    setSelected(next);
    setLastClicked(i);
  }

  async function writeCell(lead: Lead, column: string, value: string | boolean): Promise<boolean> {
    const prev = lead.fields[column];
    const shown = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
    const at = tab;
    setData((d) => d && { ...d, leads: d.leads.map((l) => (l.key === lead.key ? { ...l, fields: { ...l.fields, [column]: shown } } : l)) });
    try {
      const r = await api<{ row: number }>("/api/leads", { method: "PATCH", body: { tab: at, key: lead.key, row: lead.row, column, value } });
      if (r.row !== lead.row) void reload(`/api/leads?tab=${encodeURIComponent(at)}&refresh=1`);
      return true;
    } catch (e) {
      toast.error(`Couldn't save ${column}: ${(e as Error).message}`);
      setData((d) => d && { ...d, leads: d.leads.map((l) => (l.key === lead.key ? { ...l, fields: { ...l.fields, [column]: prev } } : l)) });
      return false;
    }
  }

  async function writeBulkCell(keys: string[], column: string, value: boolean): Promise<boolean> {
    if (!data || keys.length === 0) return false;
    const keySet = new Set(keys);
    const prevByKey = new Map(data.leads.filter((l) => keySet.has(l.key)).map((l) => [l.key, l.fields[column]]));
    const shown = value ? "TRUE" : "FALSE";
    const at = tab;
    setData((d) => d && {
      ...d,
      leads: d.leads.map((l) => (keySet.has(l.key) ? { ...l, fields: { ...l.fields, [column]: shown } } : l)),
    });
    let ok = false;
    await pend.run("bulkTrack", async () => {
      try {
        const r = await api<{ updated: number; missing: string[] }>("/api/leads", { method: "PATCH", body: { tab: at, keys, column, value } });
        const label = TRACK_SHORT[column] ?? column;
        toast.success(`${value ? "Checked" : "Unchecked"} “${label}” on ${plural(r.updated, "lead")}` + (r.missing.length ? ` · ${r.missing.length} not found` : ""));
        ok = true;
      } catch (e) {
        toast.error(`Couldn't update ${TRACK_SHORT[column] ?? column}: ${(e as Error).message}`);
        setData((d) => d && {
          ...d,
          leads: d.leads.map((l) => (prevByKey.has(l.key) ? { ...l, fields: { ...l.fields, [column]: prevByKey.get(l.key) ?? "" } } : l)),
        });
      }
    });
    return ok;
  }

  async function deleteKeys(keys: string[]) {
    if (!data || keys.length === 0) return;
    const set = new Set(keys);
    const leads = data.leads.filter((l) => set.has(l.key));
    const emailed = leads.filter((l) => isTrue(l.fields.email_sent) || data.app[l.key]).length;
    const ok = await confirmDialog({
      tone: "danger", confirmLabel: `Delete ${plural(leads.length, "lead")}`,
      title: `Delete ${plural(leads.length, "lead")} from “${tab}”?`,
      body: <>
        <ul>{leads.slice(0, 6).map((l) => <li key={l.key}><strong>{l.fields.Contact || "?"}</strong> · {l.fields.Organization || "?"}</li>)}
          {leads.length > 6 && <li>and {leads.length - 6} more</li>}</ul>
        The rows are copied to the <strong>Deleted leads</strong> tab first, so you can restore them by hand.
        {emailed > 0 && <><br /><br />{emailed} of them are emailed or in a campaign: unsent emails are cancelled; sent history stays.</>}
      </>,
    });
    if (!ok) return;
    await pend.run("delete", async () => {
      try {
        const r = await api<{ deleted: number; missing: string[]; cancelled: number }>("/api/leads", { method: "DELETE", body: { tab, keys } });
        setSelected((s) => new Set([...s].filter((k) => !set.has(k))));
        setOpen(null);
        await reload(`/api/leads?tab=${encodeURIComponent(tab)}&refresh=1`);
        toast.success(`${plural(r.deleted, "lead")} deleted and archived` + (r.missing.length ? ` · ${r.missing.length} were already gone` : "") + (r.cancelled ? ` · ${plural(r.cancelled, "email")} cancelled` : ""));
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function newList() {
    const title = await promptDialog({ title: "New lead list", label: "Tab name", hint: "Creates a new tab in the sheet with the standard header.", confirmLabel: "Create tab" });
    if (!title) return;
    await pend.run("newList", async () => {
      try {
        await api("/api/tabs", { body: { title } });
        await reloadTabs();
        setTab(title);
        toast.success(`Lead list “${title}” created`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  const refresh = () => pend.run("refresh", () => reload(`/api/leads?tab=${encodeURIComponent(tab)}&refresh=1`));
  const tracking = data?.tracking ?? [];
  const isAiStartups = Boolean(data?.header.includes("Company Name") && data?.header.includes("Stage / Signal") && !data?.header.includes("Organization"));
  const allVisibleSelected = visible.length > 0 && visible.every((l) => selected.has(l.key));
  const openLead = data?.leads.find((l) => l.key === open) ?? null;
  const trackLead = track && data?.leads.find((l) => l.key === track.key);

  const progress = (l: Lead) => {
    const li = tracking.filter((t) => LI_COLS.includes(t));
    const em = tracking.filter((t) => !LI_COLS.includes(t));
    const dot = (t: string) => <span key={t} className={`pd ${isTrue(l.fields[t]) ? "on" : ""} ${/reply|replied/.test(t) ? "reply" : ""}`} />;
    const label = tracking.filter((t) => isTrue(l.fields[t])).map((t) => TRACK_SHORT[t] ?? t).join(", ") || "Not contacted";
    return (
      <button className="progress" aria-label={`Progress: ${label}. Click to edit`} title={label}
        onClick={(e) => { e.stopPropagation(); setTrack(track?.key === l.key ? null : { el: e.currentTarget, key: l.key }); }}>
        {li.map(dot)}{li.length > 0 && em.length > 0 && <span className="gap" />}{em.map(dot)}
      </button>
    );
  };

  const tabSelect = (
    <select value={tab} onChange={(e) => setTab(e.target.value)} aria-label="Lead list" style={{ minWidth: 180 }} disabled={!tabsData}>
      {!tabsData && <option>Loading…</option>}
      {tabsData?.tabs.map((t) => <option key={t.title}>{t.title}</option>)}
    </select>
  );

  return (
    <div>
      <PageHeader title="Leads" subtitle="Researched leads from the Lead Engine sheet. Select some and draft them into a campaign."
        actions={<>
          {tabSelect}
          <Button icon="refresh" aria-label="Refresh from the sheet" title="Refresh from the sheet" pending={pend.is("refresh") || (loading && !!data)} disabled={!tab} onClick={refresh} />
          <Button icon="plus" pending={pend.is("newList")} onClick={newList}>New list</Button>
        </>} />
      <ErrorBar error={tabsError || error || err} onClose={err ? () => setErr(null) : undefined} onRetry={error ? () => void reload() : undefined} />

      {data && (
        <div className="stats">
          <Stat label="Leads in this list" value={counts.total} />
          <Stat label="Hot" value={counts.hot} tone={counts.hot ? "accent" : undefined} hint={counts.total ? `${Math.round((counts.hot / counts.total) * 100)}% of the list` : undefined} />
          <Stat label="With an email" value={counts.withEmail} />
          <Stat label="Emailed" value={counts.emailed} />
          <Stat label="Replied" value={counts.replied} tone={counts.replied ? "good" : undefined} hint={counts.emailed ? `${((counts.replied / counts.emailed) * 100).toFixed(1)}% of emailed` : undefined} />
        </div>
      )}

      <div className="toolbar">
        <div className="input-icon search">
          <Icon name="search" />
          <input ref={searchRef} placeholder="Search leads, companies, signals…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
          {!q && <span className="kbd">/</span>}
        </div>
        <Segmented label="Fit" value={fit} onChange={setFit}
          items={[{ key: "", label: "All" }, { key: "Hot", label: "Hot" }, { key: "Warm", label: "Warm" }, { key: "Cold", label: "Cold" }, { key: "none", label: "Unscored" }]} />
        <Button icon="filter" onClick={(e) => setFilterEl(filterEl ? null : e.currentTarget)} aria-haspopup="dialog" aria-expanded={!!filterEl}>
          Filters{popFilters ? ` · ${popFilters}` : ""}
        </Button>
        <span className="grow" />
        <span className="muted small-text">{data ? `${visible.length} of ${data.leads.length}` : ""}</span>
      </div>

      {(popFilters > 0 || sort || filtersOn) && (
        <div className="chips">
          {stage && <Chip onClear={() => setStage("")}>{STAGES[stage]}</Chip>}
          {emailStatus && <Chip onClear={() => setEmailStatus("")}>Email: {emailStatus}</Chip>}
          {campaignF && <Chip onClear={() => setCampaignF("")}>{campaignF === "none" ? "Not in a campaign" : campaignF === "any" ? "In any campaign" : `In ${campaignF}`}</Chip>}
          {withEmail && <Chip onClear={() => setWithEmail(false)}>Has email</Chip>}
          {posted30 && <Chip onClear={() => setPosted30(false)}>Posted last 30d</Chip>}
          {noLiContact && <Chip onClear={() => setNoLiContact(false)}>No LinkedIn contact</Chip>}
          {addedSince && <Chip onClear={() => setAddedSince("")}>Added since {addedSince}</Chip>}
          {sort && <Chip onClear={() => setSort(null)}>Sorted by {sort.key} {sort.dir === "desc" ? "↓" : "↑"}</Chip>}
          <Button variant="ghost" size="sm" onClick={clearAll}>Clear all</Button>
        </div>
      )}

      {!data && !error && <SkeletonRows rows={8} cols={6} />}
      {data && data.leads.length === 0 && (
        <div className="card"><EmptyState icon="users" title="This list is empty">Leads you research land in this tab of the sheet. Refresh once they’re added.</EmptyState></div>
      )}
      {data && data.leads.length > 0 && visible.length === 0 && (
        <div className="card"><EmptyState icon="search" title="No leads match these filters" action={<Button onClick={clearAll}>Clear filters</Button>} /></div>
      )}

      {data && visible.length > 0 && !narrow && (
        <div className="card table-card">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th className="check">
                    <input type="checkbox" checked={allVisibleSelected} aria-label="Select all shown"
                      onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(visible.map((l) => l.key)))} />
                  </th>
                  {isAiStartups ? (
                    <>
                      {sortTh("org", "Startup & founder")}
                      {sortTh("fit", "Match", "Sort by match tier: Top Match, Strong Fit, Good Fit")}
                      <th>Stage / signal</th>
                      {sortTh("email", "Email")}
                      {sortTh("location", "Remote & geo")}
                      {sortTh("campaign", "Campaign")}
                      {sortTh("progress", "Progress", "Sort by how far each lead got")}
                    </>
                  ) : (
                    <>
                      {sortTh("org", "Lead")}{sortTh("email", "Email")}{sortTh("fit", "Fit", "Sort by Fit: Hot, Warm, Cold")}
                      {sortTh("location", "Location")}{sortTh("added", "Added")}{sortTh("campaign", "Campaign")}
                      {sortTh("progress", "Progress", "Sort by how far each lead got")}
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {visible.map((l, i) => {
                  const f = l.fields;
                  const app = data.app[l.key];
                  const li = /linkedin\.com\/in\//i.test(f["LinkedIn (person)"] ?? "");
                  const badge = (f["Relevance Badge"] ?? "").trim();
                  const badgeParts = badge.split(/\s*[—–-]\s*/);
                  const badgeTier = badgeParts[0] || "";
                  const badgeDetail = badgeParts.slice(1).join(" — ");
                  const srcUrl = (f["Source URL"] ?? "").trim();
                  return (
                    <tr key={l.key + l.row} tabIndex={0} className={`clickable ${selected.has(l.key) ? "selected" : ""}`}
                      onClick={() => setOpen(l.key)}
                      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(l.key); } }}
                      onContextMenu={(e) => { e.preventDefault(); if (!selected.has(l.key)) setSelected(new Set([l.key])); setMenu({ x: e.clientX, y: e.clientY }); }}>
                      <td className="check" onClick={(e) => { e.stopPropagation(); toggleRow(i, e.shiftKey); }}>
                        <input type="checkbox" readOnly checked={selected.has(l.key)} aria-label={`Select ${f.Contact}`} tabIndex={-1} />
                      </td>
                      <td>
                        <div className="lead-cell">
                          <Avatar name={f.Organization || "?"} />
                          <div className="grow">
                            <div className="org truncate">{f.Organization || "—"}</div>
                            <div className="cell-sub truncate">{f.Contact}{f["Job title"] ? ` · ${f["Job title"]}` : ""}</div>
                          </div>
                          {li && <a className="icon-link" href={f["LinkedIn (person)"]} target="_blank" rel="noreferrer" aria-label={`${f.Contact} on LinkedIn`} title="LinkedIn profile" onClick={(e) => e.stopPropagation()}><Icon name="linkedin" size={14} /></a>}
                        </div>
                      </td>
                      {isAiStartups ? (
                        <>
                          <td style={{ maxWidth: 230 }}>
                            <div className="row tight" style={{ flexWrap: "nowrap" }}>
                              <FitBadge fit={badgeTier || f.Fit} />
                            </div>
                            {badgeDetail && <div className="cell-sub truncate" title={badge}>{badgeDetail}</div>}
                          </td>
                          <td style={{ maxWidth: 250 }}>
                            <div className="small-text truncate" title={f["Stage / Signal"]}>{f["Stage / Signal"] || "—"}</div>
                            <div className="cell-sub row tight">
                              {f["Source"] && (
                                /^https?:\/\//.test(srcUrl)
                                  ? <a href={srcUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={srcUrl}>{f["Source"]} ↗</a>
                                  : <span>{f["Source"]}</span>
                              )}
                            </div>
                          </td>
                          <td><div className="email-cell">{emailIcon(f["Email status"], f["Email (person)"])}<span className={`truncate ${hasEmail(f["Email (person)"]) ? "" : "muted"}`}>{hasEmail(f["Email (person)"]) ? f["Email (person)"] : f["Email (person)"] || "—"}</span></div></td>
                          <td className="small-text" style={{ maxWidth: 170 }}>
                            <div className="truncate" title={f["Remote Policy"]}>{f["Remote Policy"] || "—"}</div>
                            <div className="cell-sub truncate" title={f.Location}>{f.Location || "—"}</div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td><div className="email-cell">{emailIcon(f["Email status"], f["Email (person)"])}<span className={`truncate ${hasEmail(f["Email (person)"]) ? "" : "muted"}`}>{hasEmail(f["Email (person)"]) ? f["Email (person)"] : f["Email (person)"] || "—"}</span></div></td>
                          <td><FitBadge fit={f.Fit} /></td>
                          <td className="small-text text-2"><div className="truncate" style={{ maxWidth: 150 }} title={f.Location}>{f.Location}</div></td>
                          <td className="small-text muted nowrap num">{f["Date added"]}</td>
                        </>
                      )}
                      <td className="small-text">{app ? <div className="stack" style={{ gap: 3 }}><span className="truncate" style={{ maxWidth: 130 }}>{app.campaign}</span><Badge value={app.status} /></div> : <span className="muted">—</span>}</td>
                      <td>{progress(l)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && visible.length > 0 && narrow && (
        <div className="lead-cards">
          {visible.map((l, i) => {
            const f = l.fields;
            return (
              <div key={l.key + l.row} className={`card lead-card ${selected.has(l.key) ? "selected" : ""}`} onClick={() => setOpen(l.key)}>
                <input type="checkbox" checked={selected.has(l.key)} aria-label={`Select ${f.Contact}`} onClick={(e) => e.stopPropagation()} onChange={() => toggleRow(i, false)} style={{ marginTop: 8 }} />
                <Avatar name={f.Organization || "?"} />
                <div className="grow">
                  <div className="row between"><strong className="truncate">{f.Organization}</strong><FitBadge fit={f.Fit} /></div>
                  <div className="cell-sub truncate">{f.Contact}{f["Job title"] ? ` · ${f["Job title"]}` : ""}</div>
                  <div className="row mt-2" onClick={(e) => e.stopPropagation()}>{progress(l)}<span className="muted small-text truncate">{f.Location}</span></div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected.size > 0 && (
        <div className="bulkbar" role="toolbar" aria-label="Selected leads">
          <span className="count">{selected.size} selected</span>
          <Button variant="primary" size="sm" icon="sparkle" onClick={() => setDraftKeys([...selected])}>Draft into campaign</Button>
          {tracking.length > 0 && (
            <Button variant="secondary" size="sm" icon="check" pending={pend.is("bulkTrack")} aria-haspopup="dialog" aria-expanded={!!bulkTrack}
              onClick={(e) => setBulkTrack(bulkTrack ? null : e.currentTarget)}>Progress</Button>
          )}
          <Button variant="secondary" size="sm" icon="trash" pending={pend.is("delete")} onClick={() => deleteKeys([...selected])}>Delete</Button>
          <Button variant="ghost" size="sm" icon="x" aria-label="Clear selection" onClick={() => setSelected(new Set())} />
        </div>
      )}

      {menu && (
        <Popover anchor={menu} onClose={() => setMenu(null)}>
          <MenuList onClose={() => setMenu(null)} items={[
            { label: `Draft ${selected.size} into a campaign…`, icon: "sparkle", onClick: () => setDraftKeys([...selected]) },
            ...(tracking.length > 0 ? [{ label: `Update progress (${selected.size})…`, icon: "check" as const, onClick: () => setBulkTrack({ x: menu.x, y: menu.y }) }] : []),
            { label: "Open details", icon: "chevronRight", disabled: selected.size !== 1, onClick: () => setOpen([...selected][0]) },
            "sep",
            { label: `Delete ${selected.size} from the sheet…`, icon: "trash", danger: true, onClick: () => void deleteKeys([...selected]) },
            { label: "Clear selection", icon: "x", onClick: () => setSelected(new Set()) },
          ]} />
        </Popover>
      )}

      {filterEl && (
        <Popover anchor={filterEl} onClose={() => setFilterEl(null)}>
          <div className="filter-pop">
            <Field label="Stage" htmlFor="f-stage">
              <select id="f-stage" value={stage} onChange={(e) => setStage(e.target.value)}>{Object.entries(STAGES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </Field>
            <Field label="Email status" htmlFor="f-es">
              <select id="f-es" value={emailStatus} onChange={(e) => setEmailStatus(e.target.value)}>
                <option value="">Any email status</option>{emailStatuses.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Campaign" htmlFor="f-camp">
              <select id="f-camp" value={campaignF} onChange={(e) => setCampaignF(e.target.value)}>
                <option value="">Any</option><option value="none">Not in a campaign</option><option value="any">In any campaign</option>
                {campaignNames.map((c) => <option key={c} value={c}>In: {c}</option>)}
              </select>
            </Field>
            <Field label="Added since" htmlFor="f-since"><input id="f-since" type="date" value={addedSince} onChange={(e) => setAddedSince(e.target.value)} /></Field>
            <div className="stack" style={{ gap: 8 }}>
              <label className="check-label"><input type="checkbox" checked={withEmail} onChange={(e) => setWithEmail(e.target.checked)} /> Has a usable email</label>
              <label className="check-label"><input type="checkbox" checked={posted30} onChange={(e) => setPosted30(e.target.checked)} /> Posted on LinkedIn in the last 30 days</label>
              <label className="check-label"><input type="checkbox" checked={noLiContact} onChange={(e) => setNoLiContact(e.target.checked)} /> No LinkedIn contact</label>
            </div>
          </div>
        </Popover>
      )}

      {track && trackLead && (
        <Popover anchor={track.el} onClose={() => setTrack(null)}>
          <TrackingEditor lead={trackLead} tracking={tracking} onChange={(c, v) => void writeCell(trackLead, c, v)} />
        </Popover>
      )}

      {bulkTrack && data && selected.size > 0 && (
        <Popover anchor={bulkTrack} onClose={() => setBulkTrack(null)}>
          <BulkTrackingEditor
            leads={data.leads.filter((l) => selected.has(l.key))}
            tracking={tracking}
            busy={pend.is("bulkTrack")}
            onChange={(c, v) => void writeBulkCell([...selected], c, v)}
          />
        </Popover>
      )}

      {openLead && data && (
        <LeadDrawer lead={openLead} app={data.app[openLead.key]} tracking={tracking} onClose={() => setOpen(null)}
          onWrite={(c, v) => writeCell(openLead, c, v)}
          onDraft={() => setDraftKeys([openLead.key])} onDelete={() => void deleteKeys([openLead.key])} deleting={pend.is("delete")} />
      )}

      {draftKeys && <DraftDialog tab={tab} keys={draftKeys} onClose={() => setDraftKeys(null)}
        onDone={() => { setSelected(new Set()); void reload(); }} />}
    </div>
  );
}

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return <span className="chip">{children}<button onClick={onClear} aria-label="Remove filter"><Icon name="x" size={12} /></button></span>;
}

function TrackingEditor({ lead, tracking, onChange }: { lead: Lead; tracking: string[]; onChange: (col: string, v: boolean) => void }) {
  const li = tracking.filter((t) => LI_COLS.includes(t));
  const em = tracking.filter((t) => !LI_COLS.includes(t));
  const box = (t: string) => (
    <label key={t}><input type="checkbox" checked={isTrue(lead.fields[t])} onChange={(e) => onChange(t, e.target.checked)} />{TRACK_SHORT[t] ?? t}</label>
  );
  return (
    <div className="track-pop">
      {li.length > 0 && <><div className="grp">LinkedIn</div>{li.map(box)}</>}
      {em.length > 0 && <><div className="grp">Email</div>{em.map(box)}</>}
      <div className="muted small-text mt-2">Saved straight to the sheet.</div>
    </div>
  );
}

function TriCheckbox({ checked, indeterminate, disabled, onChange }: { checked: boolean; indeterminate: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={() => onChange(!checked)} />;
}

function BulkTrackingEditor({ leads, tracking, busy, onChange }: { leads: Lead[]; tracking: string[]; busy: boolean; onChange: (col: string, v: boolean) => void }) {
  const li = tracking.filter((t) => LI_COLS.includes(t));
  const em = tracking.filter((t) => !LI_COLS.includes(t));
  const total = leads.length;
  const box = (t: string) => {
    const onCount = leads.filter((l) => isTrue(l.fields[t])).length;
    const allOn = total > 0 && onCount === total;
    const mixed = onCount > 0 && onCount < total;
    return (
      <label key={t} style={{ justifyContent: "space-between", opacity: busy ? 0.65 : 1 }}>
        <span className="row tight" style={{ flexWrap: "nowrap" }}>
          <TriCheckbox checked={allOn} indeterminate={mixed} disabled={busy} onChange={(next) => onChange(t, next)} />
          <span>{TRACK_SHORT[t] ?? t}</span>
        </span>
        {onCount > 0 && <span className="muted small-text num">{onCount}/{total}</span>}
      </label>
    );
  };
  return (
    <div className="track-pop" style={{ minWidth: 230 }}>
      <div className="small-text" style={{ fontWeight: 600, marginBottom: 6 }}>
        Update {plural(total, "lead")}
      </div>
      {li.length > 0 && <><div className="grp">LinkedIn</div>{li.map(box)}</>}
      {em.length > 0 && <><div className="grp">Email</div>{em.map(box)}</>}
      <div className="muted small-text mt-2">{busy ? "Saving to sheet…" : "Applies to all selected leads."}</div>
    </div>
  );
}

function EditableField({ label, value, placeholder, onSave }: { label: string; value: string; placeholder?: string; onSave: (v: string) => Promise<boolean> }) {
  const [v, setV] = useState(value);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setV(value); }, [value]);
  if (!editing) {
    return (
      <div className="row tight" style={{ flexWrap: "nowrap" }}>
        <span className={`grow ${value ? "" : "muted"}`} style={{ overflowWrap: "anywhere" }}>{value || "—"}</span>
        <Button variant="ghost" size="sm" icon="edit" aria-label={`Edit ${label}`} onClick={() => setEditing(true)} />
      </div>
    );
  }
  return (
    <form className="row tight" style={{ flexWrap: "nowrap" }} onSubmit={async (e) => {
      e.preventDefault();
      setSaving(true);
      const ok = await onSave(v.trim());
      setSaving(false);
      if (ok) { setEditing(false); toast.success(`${label} saved to the sheet`); }
    }}>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="grow" aria-label={label}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setV(value); setEditing(false); } }} />
      <Button size="sm" variant="primary" type="submit" pending={saving} disabled={v.trim() === value}>Save</Button>
      <Button size="sm" variant="ghost" type="button" onClick={() => { setV(value); setEditing(false); }}>Cancel</Button>
    </form>
  );
}

function LeadDrawer({ lead, app, tracking, onClose, onWrite, onDraft, onDelete, deleting }: {
  lead: Lead; app?: { status: string; campaign: string }; tracking: string[]; onClose: () => void;
  onWrite: (col: string, v: string | boolean) => Promise<boolean>; onDraft: () => void; onDelete: () => void; deleting: boolean;
}) {
  const f = lead.fields;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const sources = (f.Sources ?? "").split(/[\s,]+/).filter((s) => /^https?:\/\//.test(s));
  const li = /linkedin\.com\/in\//i.test(f["LinkedIn (person)"] ?? "");
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside ref={ref} tabIndex={-1} className="drawer" role="dialog" aria-modal="true" aria-label={`${f.Organization} details`}>
        <div className="drawer-head">
          <Avatar name={f.Organization || "?"} size={40} />
          <div className="grow">
            <div className="row tight"><h3 style={{ fontSize: 16 }}>{f.Organization}</h3><FitBadge fit={f.Fit} /></div>
            <div className="text-2 small-text">{f.Contact}{f["Job title"] ? ` · ${f["Job title"]}` : ""}</div>
            <div className="row mt-2">
              <Button size="sm" variant="primary" icon="sparkle" onClick={onDraft}>Draft email</Button>
              {li && <a className="btn sm" href={f["LinkedIn (person)"]} target="_blank" rel="noreferrer"><Icon name="linkedin" size={14} />LinkedIn</a>}
              {f.Website && <a className="btn sm" href={/^https?:/.test(f.Website) ? f.Website : `https://${f.Website}`} target="_blank" rel="noreferrer"><Icon name="external" size={14} />Website</a>}
              <Button size="sm" variant="danger" icon="trash" pending={deleting} onClick={onDelete}>Delete</Button>
            </div>
          </div>
          <Button variant="ghost" size="sm" icon="x" aria-label="Close" onClick={onClose} />
        </div>
        <div className="drawer-body">
          <div className="drawer-section">
            <h4>Contact</h4>
            <dl className="kv">
              <dt>Email</dt><dd><EditableField label="Email" value={f["Email (person)"] ?? ""} placeholder="name@company.com or Not found" onSave={(v) => onWrite("Email (person)", v)} /></dd>
              <dt>Email status</dt><dd>{f["Email status"] || <span className="muted">—</span>}</dd>
              <dt>LinkedIn</dt><dd><EditableField label="LinkedIn" value={f["LinkedIn (person)"] ?? ""} placeholder="https://linkedin.com/in/… or Not found" onSave={(v) => onWrite("LinkedIn (person)", v)} /></dd>
              <dt>Location</dt><dd>{f.Location || "—"}</dd>
              <dt>Headcount</dt><dd>{f.Headcount || "—"}</dd>
              <dt>Latest post</dt><dd>{f["Latest post"] || "—"}{f["Posted last 30d"] ? ` · posted last 30d: ${f["Posted last 30d"]}` : ""}</dd>
              <dt>Campaign</dt><dd>{app ? <span className="row tight">{app.campaign} <Badge value={app.status} /></span> : <span className="muted">Not in a campaign</span>}</dd>
              <dt>Added</dt><dd>{f["Date added"] || "—"} <span className="muted">· sheet row {lead.row}</span></dd>
            </dl>
          </div>
          <div className="drawer-section">
            <h4>Progress</h4>
            <TrackingEditor lead={lead} tracking={tracking} onChange={(c, v) => void onWrite(c, v)} />
          </div>
          {DETAIL_SECTIONS.filter(([c]) => f[c]).map(([c, title]) => (
            <div key={c} className="drawer-section"><h4>{title}</h4><div className="val">{f[c]}</div></div>
          ))}
          {sources.length > 0 && (
            <div className="drawer-section">
              <h4>Sources</h4>
              <div className="row tight">{sources.map((s) => {
                let host = s;
                try { host = new URL(s).hostname.replace(/^www\./, ""); } catch {}
                return <a key={s} className="chip plain" href={s} target="_blank" rel="noreferrer" title={s}>{host}</a>;
              })}</div>
            </div>
          )}
        </div>
      </aside>
    </>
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
    if (!cid || busy) return;
    setBusy(true);
    setErr(null);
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
    <Modal title={result ? "Drafting started" : `Draft ${plural(keys.length, "lead")}`} onClose={onClose} busy={busy}
      footer={!result ? (campaigns.length > 0 && <>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" icon="sparkle" pending={busy} onClick={go}>{busy ? "Starting…" : `Draft ${plural(keys.length, "email")}`}</Button>
      </>) : <>
        <Button onClick={onClose}>Close</Button>
        <Link className="btn primary" href={`/campaigns/${cid}`}>Review drafts <Icon name="chevronRight" size={14} /></Link>
      </>}>
      <ErrorBar error={err} />
      {!result ? (
        !data ? <p className="muted">Loading campaigns…</p> : campaigns.length === 0 ? (
          <EmptyState icon="send" title="No campaigns yet" action={<Link className="btn primary" href="/campaigns">Create a campaign</Link>}>
            The drafting brief lives on the campaign, so create one first.
          </EmptyState>
        ) : (
          <Field label="Campaign" htmlFor="dd-c" hint="Its drafting brief is used. Leads without a valid email, already emailed, suppressed or already in a campaign are skipped automatically.">
            <select id="dd-c" value={cid ?? ""} onChange={(e) => setCid(Number(e.target.value))}>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
            </select>
          </Field>
        )
      ) : (
        <>
          <p><strong>{plural(result.created, "draft")}</strong> {result.created === 1 ? "is" : "are"} being written by the AI. They appear in the campaign as they finish.</p>
          {result.rejected.length > 0 && (
            <>
              <p className="muted small-text mt-3">Skipped ({result.rejected.length}):</p>
              <div className="card table-card"><div className="table-scroll free" style={{ maxHeight: 240 }}>
                <table><tbody>{result.rejected.map((r) => <tr key={r.key}><td>{r.name}</td><td className="muted small-text">{r.reason}</td></tr>)}</tbody></table>
              </div></div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
