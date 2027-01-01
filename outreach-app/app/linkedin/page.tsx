"use client";
import { useEffect, useMemo, useState } from "react";
import { api, useData, usePending } from "@/components/api";
import { Icon } from "@/components/icons";
import {
  Button, Callout, EmptyState, ErrorBar, PageHeader, SkeletonCards, Stat, toast,
} from "@/components/ui";

type QueueStatus = "New" | "Warmed" | "Connected" | "Accepted" | "DM Sent" | "Replied" | "Skipped";

interface LinkedInQueueItem {
  row: number;
  date_added: string;
  name: string;
  job_title: string;
  company: string;
  website: string;
  size_revenue: string;
  location: string;
  linkedin_url: string;
  signal_type: string;
  signal_age: string;
  signal_summary: string;
  signal_url: string;
  warm_up_comment: string;
  dm_draft: string;
  status: QueueStatus;
  notes: string;
}

interface LinkedInResponse {
  configured: boolean;
  tab: string;
  rows: LinkedInQueueItem[];
  prompt: string;
}

type StatusFilter = "All" | "Active" | QueueStatus;

const STATUSES: QueueStatus[] = ["New", "Warmed", "Connected", "Accepted", "DM Sent", "Replied", "Skipped"];
const STATUS_FILTERS: StatusFilter[] = ["All", "Active", ...STATUSES];
const SIGNAL_TYPES = ["Post Ask", "Creator Comment", "Active Ad", "Hiring", "Review Pain"];

const NEXT_STATUS: Partial<Record<QueueStatus, { next: QueueStatus; label: string }>> = {
  New: { next: "Warmed", label: "Mark Warmed" },
  Warmed: { next: "Connected", label: "Mark Connected" },
  Connected: { next: "Accepted", label: "Mark Accepted" },
  Accepted: { next: "DM Sent", label: "Mark DM Sent" },
  "DM Sent": { next: "Replied", label: "Mark Replied" },
};

const STATUS_TONE: Record<QueueStatus, "good" | "warn" | "bad" | "info" | "muted" | "accent"> = {
  New: "accent",
  Warmed: "warn",
  Connected: "info",
  Accepted: "info",
  "DM Sent": "warn",
  Replied: "good",
  Skipped: "muted",
};

const STATUS_ORDER: Record<QueueStatus, number> = {
  New: 0,
  Warmed: 1,
  Connected: 2,
  Accepted: 3,
  "DM Sent": 4,
  Replied: 5,
  Skipped: 6,
};

function safeUrl(raw: string): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}

function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

function signalTone(type: string): "good" | "warn" | "info" | "accent" | "muted" {
  const t = type.toLowerCase();
  if (t.includes("post ask")) return "accent";
  if (t.includes("creator")) return "info";
  if (t.includes("ad")) return "warn";
  if (t.includes("hiring")) return "good";
  if (t.includes("review")) return "warn";
  return "muted";
}

function DraftBox({
  label,
  text,
  copyLabel,
  hint,
  onCopy,
}: {
  label: string;
  text: string;
  copyLabel: string;
  hint?: string;
  onCopy: () => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "12px 14px",
        borderRadius: "var(--r-md)",
        border: "1px solid var(--border)",
        background: "var(--surface-2)",
        minWidth: 0,
      }}
    >
      <div className="row between" style={{ gap: 8, alignItems: "center" }}>
        <div className="row tight" style={{ gap: 8, alignItems: "baseline" }}>
          <span className="small-text" style={{ fontWeight: 600, color: "var(--text-2)" }}>{label}</span>
          {hint && <span className="small-text muted">{hint}</span>}
        </div>
        <Button size="sm" icon="copy" onClick={onCopy} disabled={!text.trim()}>
          {copyLabel}
        </Button>
      </div>
      <div
        style={{
          fontSize: 13.5,
          lineHeight: 1.55,
          whiteSpace: "pre-wrap",
          color: text.trim() ? "var(--text)" : "var(--text-3)",
          overflowWrap: "anywhere",
        }}
      >
        {text.trim() || "—"}
      </div>
    </div>
  );
}

function QueueCard({
  item,
  busy,
  onCopy,
  onPatch,
}: {
  item: LinkedInQueueItem;
  busy: boolean;
  onCopy: (text: string, msg: string) => void;
  onPatch: (item: LinkedInQueueItem, patch: { status?: QueueStatus; notes?: string }) => Promise<void>;
}) {
  const [noteDraft, setNoteDraft] = useState(item.notes ?? "");

  useEffect(() => {
    setNoteDraft(item.notes ?? "");
  }, [item.notes, item.row]);

  const liUrl = safeUrl(item.linkedin_url);
  const sigUrl = safeUrl(item.signal_url);
  const webUrl = safeUrl(item.website);
  const advance = NEXT_STATUS[item.status];
  const noteDirty = noteDraft.trim() !== (item.notes ?? "").trim();
  const dmWords = wordCount(item.dm_draft ?? "");

  async function saveNote() {
    if (!noteDirty || busy) return;
    await onPatch(item, { notes: noteDraft.trim() });
  }

  return (
    <article
      className="card card-pad"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        opacity: item.status === "Skipped" ? 0.72 : 1,
      }}
    >
      {/* Header */}
      <div className="row between" style={{ alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: "1 1 320px" }}>
          <div className="row tight" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <strong style={{ fontSize: 15.5, letterSpacing: "-0.01em" }}>{item.name || "Unnamed prospect"}</strong>
            <span className={`pill ${STATUS_TONE[item.status]}`}>
              <span className="dot" />
              {item.status}
            </span>
            {item.signal_type && (
              <span className={`pill ${signalTone(item.signal_type)}`}>
                {item.signal_type}
              </span>
            )}
            {item.signal_age && (
              <span className="small-text muted">{item.signal_age}</span>
            )}
          </div>
          <div className="card-sub" style={{ marginTop: 4 }}>
            {item.job_title ? <span>{item.job_title}</span> : null}
            {item.job_title && item.company ? <span> @ </span> : null}
            {item.company ? <strong>{item.company}</strong> : null}
            {!item.job_title && !item.company ? "—" : null}
            {item.date_added ? <span className="muted"> · Added {item.date_added}</span> : null}
          </div>
          {(item.size_revenue || item.location) && (
            <div className="row tight" style={{ marginTop: 8, gap: 6, flexWrap: "wrap" }}>
              {item.size_revenue && <span className="chip plain">{item.size_revenue}</span>}
              {item.location && <span className="chip plain">{item.location}</span>}
            </div>
          )}
        </div>

        {/* Action links */}
        <div className="row tight" style={{ gap: 6, flexWrap: "wrap" }}>
          {liUrl && (
            <a
              href={liUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn secondary sm"
              style={{ textDecoration: "none" }}
            >
              <Icon name="linkedin" size={14} />
              <span>Open LinkedIn</span>
            </a>
          )}
          {sigUrl && (
            <a
              href={sigUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn secondary sm"
              style={{ textDecoration: "none" }}
            >
              <Icon name="external" size={14} />
              <span>Open Signal</span>
            </a>
          )}
          {webUrl && (
            <a
              href={webUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn ghost sm"
              style={{ textDecoration: "none" }}
            >
              <Icon name="external" size={14} />
              <span>Website</span>
            </a>
          )}
        </div>
      </div>

      {/* Why today */}
      {item.signal_summary && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "var(--r-md)",
            background: "var(--accent-soft)",
            border: "1px solid color-mix(in srgb, var(--accent) 22%, transparent)",
            fontSize: 13.5,
            lineHeight: 1.55,
          }}
        >
          <span
            className="small-text"
            style={{ fontWeight: 650, color: "var(--accent-text)", marginRight: 8, textTransform: "uppercase", letterSpacing: "0.03em" }}
          >
            Why today
          </span>
          <span style={{ color: "var(--text)" }}>{item.signal_summary}</span>
        </div>
      )}

      {/* Draft boxes */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: item.warm_up_comment?.trim() ? "repeat(auto-fit, minmax(280px, 1fr))" : "1fr",
          gap: 12,
        }}
      >
        {item.warm_up_comment?.trim() && (
          <DraftBox
            label="Warm-up comment"
            text={item.warm_up_comment}
            copyLabel="Copy comment"
            onCopy={() => onCopy(item.warm_up_comment, "Warm-up comment copied")}
          />
        )}
        <DraftBox
          label="DM draft"
          hint={dmWords > 0 ? `${dmWords} word${dmWords === 1 ? "" : "s"}` : "<35 words"}
          text={item.dm_draft}
          copyLabel="Copy DM"
          onCopy={() => onCopy(item.dm_draft, "DM draft copied")}
        />
      </div>

      {/* Footer action row */}
      <div
        className="row between"
        style={{
          gap: 10,
          paddingTop: 12,
          borderTop: "1px solid var(--border)",
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div className="row tight" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {advance && (
            <Button
              variant="primary"
              size="sm"
              pending={busy}
              onClick={() => void onPatch(item, { status: advance.next })}
            >
              {advance.label}
            </Button>
          )}
          <select
            aria-label={`Status for ${item.name || "prospect"}`}
            value={item.status}
            disabled={busy}
            onChange={(e) => void onPatch(item, { status: e.target.value as QueueStatus })}
            style={{ width: 140 }}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <form
          className="row tight"
          style={{ gap: 6, flex: "1 1 260px", maxWidth: 480, flexWrap: "nowrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            void saveNote();
          }}
        >
          <input
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={() => void saveNote()}
            placeholder="Add note (saves on blur or Enter)…"
            aria-label={`Notes for ${item.name || "prospect"}`}
            style={{ width: "100%" }}
          />
          <Button
            type="submit"
            size="sm"
            variant={noteDirty ? "primary" : "secondary"}
            disabled={!noteDirty || busy}
          >
            Save
          </Button>
        </form>
      </div>
    </article>
  );
}

export default function LinkedInQueuePage() {
  const { data, error, loading, reload, setData } = useData<LinkedInResponse>("/api/linkedin", 60_000);
  const pend = usePending();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Active");
  const [signalFilter, setSignalFilter] = useState<string>("All");
  const [search, setSearch] = useState("");

  const rows = data?.rows ?? [];
  const prompt = data?.prompt ?? "";
  const tabName = data?.tab || "LinkedIn Queue";

  const stats = useMemo(() => {
    let toAction = 0;
    let connectedAccepted = 0;
    let dmSent = 0;
    let replied = 0;
    for (const r of rows) {
      if (r.status === "New" || r.status === "Warmed") toAction++;
      else if (r.status === "Connected" || r.status === "Accepted") connectedAccepted++;
      else if (r.status === "DM Sent") dmSent++;
      else if (r.status === "Replied") replied++;
    }
    return { toAction, connectedAccepted, dmSent, replied };
  }, [rows]);

  const filterCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      All: rows.length,
      Active: 0,
      New: 0,
      Warmed: 0,
      Connected: 0,
      Accepted: 0,
      "DM Sent": 0,
      Replied: 0,
      Skipped: 0,
    };
    for (const r of rows) {
      counts[r.status] = (counts[r.status] ?? 0) + 1;
      if (r.status !== "Skipped") counts.Active++;
    }
    return counts;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (statusFilter === "Active" && r.status === "Skipped") return false;
        if (statusFilter !== "All" && statusFilter !== "Active" && r.status !== statusFilter) return false;
        if (signalFilter !== "All" && r.signal_type !== signalFilter) return false;
        if (q) {
          const hay = [r.name, r.company, r.job_title, r.signal_summary, r.location]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const d = (b.date_added ?? "").localeCompare(a.date_added ?? "");
        if (d !== 0) return d;
        const sa = STATUS_ORDER[a.status] ?? 99;
        const sb = STATUS_ORDER[b.status] ?? 99;
        if (sa !== sb) return sa - sb;
        return a.row - b.row;
      });
  }, [rows, statusFilter, signalFilter, search]);

  async function copyText(text: string, label: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label);
    } catch {
      toast.error("Could not copy automatically — select the text manually");
    }
  }

  async function refresh() {
    await pend.run("refresh", async () => {
      await reload("/api/linkedin?refresh=1");
    });
  }

  async function patchRow(item: LinkedInQueueItem, patch: { status?: QueueStatus; notes?: string }) {
    await pend.run(`row:${item.row}`, async () => {
      try {
        const res = await api<{ item: LinkedInQueueItem }>(`/api/linkedin/${item.row}`, {
          method: "PATCH",
          body: { linkedin_url: item.linkedin_url, ...patch },
        });
        setData((prev) =>
          prev
            ? {
                ...prev,
                rows: prev.rows.map((r) => (r.row === item.row ? res.item : r)),
              }
            : prev,
        );
        if (patch.status) toast.success(`${item.name || "Prospect"} marked ${patch.status}`);
        else if (patch.notes !== undefined) toast.success("Note saved");
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="LinkedIn Queue"
        subtitle={
          <>
            Synced live with the <strong>{tabName}</strong> tab — 24–48h high-intent SMB signals (<strong>$2M–$10M</strong> rev).
          </>
        }
        actions={
          <>
            <Button
              icon="refresh"
              pending={pend.is("refresh") || (loading && !data)}
              onClick={() => void refresh()}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              icon="copy"
              disabled={!prompt}
              onClick={() => void copyText(prompt, "Run prompt copied — paste into T3 Code")}
            >
              Copy Run Prompt
            </Button>
          </>
        }
      />

      <ErrorBar error={error} onRetry={() => void refresh()} />

      {data && !data.configured && (
        <Callout tone="warn" title="Google Sheets is not configured">
          Set SHEET_ID and service account credentials to sync the <strong>{tabName}</strong> tab live.
        </Callout>
      )}

      {/* Summary Stats */}
      <div className="stats">
        <Stat label="To action" value={stats.toAction} hint="New + Warmed" tone="accent" />
        <Stat label="Connected / Accepted" value={stats.connectedAccepted} tone="info" />
        <Stat label="DM Sent" value={stats.dmSent} tone="warn" />
        <Stat label="Replied" value={stats.replied} tone="good" />
      </div>

      {/* Filter Bar */}
      <div className="card card-pad" style={{ marginBottom: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="cat-chips" role="tablist" aria-label="Filter by status">
          {STATUS_FILTERS.map((sf) => {
            const on = statusFilter === sf;
            return (
              <button
                key={sf}
                type="button"
                role="tab"
                aria-selected={on}
                className={on ? "on" : ""}
                onClick={() => setStatusFilter(sf)}
              >
                {sf}
                <span style={{ marginLeft: 6, opacity: on ? 0.85 : 0.55, fontVariantNumeric: "tabular-nums" }}>
                  {filterCounts[sf]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="input-icon search">
            <Icon name="search" size={15} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, company, title, signal, location…"
              aria-label="Search LinkedIn Queue"
            />
          </div>
          <select
            aria-label="Filter by signal type"
            value={signalFilter}
            onChange={(e) => setSignalFilter(e.target.value)}
          >
            <option value="All">All signals</option>
            {SIGNAL_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          {(statusFilter !== "Active" || signalFilter !== "All" || search.trim()) && (
            <Button
              size="sm"
              variant="ghost"
              icon="x"
              onClick={() => {
                setStatusFilter("Active");
                setSignalFilter("All");
                setSearch("");
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* List / Loading / Empty states */}
      {!data && !error && <SkeletonCards n={3} h={210} />}

      {data && rows.length === 0 && (
        <div className="card">
          <EmptyState
            icon="linkedin"
            title={`No prospects in ${tabName} yet`}
            action={
              <Button
                variant="primary"
                icon="copy"
                disabled={!prompt}
                onClick={() => void copyText(prompt, "Run prompt copied — paste into T3 Code")}
              >
                Copy Run Prompt
              </Button>
            }
          >
            Run the overnight or on-demand LinkedIn intent queue workflow to fill this tab with fresh 24–48h high-intent SMB signals.
          </EmptyState>
        </div>
      )}

      {data && rows.length > 0 && filtered.length === 0 && (
        <div className="card">
          <EmptyState
            icon="filter"
            title="No matching prospects"
            action={
              <Button
                onClick={() => {
                  setStatusFilter("All");
                  setSignalFilter("All");
                  setSearch("");
                }}
              >
                Show all rows
              </Button>
            }
          >
            Try adjusting your status, signal type, or search filter.
          </EmptyState>
        </div>
      )}

      {filtered.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {filtered.map((item) => (
            <QueueCard
              key={`${item.row}:${item.linkedin_url}`}
              item={item}
              busy={pend.is(`row:${item.row}`)}
              onCopy={(text, msg) => void copyText(text, msg)}
              onPatch={patchRow}
            />
          ))}
        </div>
      )}

      {/* Collapsible Run Prompt preview */}
      {prompt && (
        <div className="card card-pad" style={{ marginTop: 20 }}>
          <details>
            <summary style={{ fontWeight: 550 }}>Preview full runnable T3 Code prompt</summary>
            <div className="row between" style={{ marginTop: 10, marginBottom: 8 }}>
              <span className="small-text muted">Paste into T3 Code to run the LinkedIn Queue workflow on demand.</span>
              <Button
                size="sm"
                icon="copy"
                onClick={() => void copyText(prompt, "Run prompt copied — paste into T3 Code")}
              >
                Copy prompt
              </Button>
            </div>
            <pre
              className="mono small-text"
              style={{
                whiteSpace: "pre-wrap",
                background: "var(--surface-2)",
                padding: 12,
                borderRadius: "var(--r-sm)",
                margin: 0,
                overflowX: "auto",
                lineHeight: 1.55,
              }}
            >
              {prompt}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
