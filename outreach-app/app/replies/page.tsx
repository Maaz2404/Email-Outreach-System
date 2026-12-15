"use client";
import { useEffect, useState } from "react";
import { api, fmtDate, fmtRel, useData, useMedia, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { Badge, Button, EmptyState, ErrorBar, PageHeader, Segmented, SkeletonCards, toast } from "@/components/ui";

interface ThreadEmail {
  id: number; kind: "first" | "followup"; subject: string; body: string; sent_at: string | null;
}
interface Reply {
  id: number; kind: "reply" | "bounce" | "flagged"; from_addr: string; subject: string; body_text: string; received_at: string;
  category: string | null; category_source: string | null; reviewed: number; lead_org: string | null; mailbox_email: string; campaign_name: string | null;
  sent_emails?: ThreadEmail[];
}
const CATEGORIES: [string, string][] = [
  ["interested", "Interested"], ["not_now", "Not now"], ["not_interested", "Not interested"],
  ["wrong_person", "Wrong person"], ["out_of_office", "Out of office"], ["bounce", "Bounce"],
];
type Filter = "unreviewed" | "all" | "flagged";

export default function RepliesPage() {
  const [filter, setFilter] = useState<Filter>("unreviewed");
  const { data, error, reload, setData } = useData<{ replies: Reply[] }>(`/api/replies?filter=${filter}`, 60_000);
  const [sel, setSel] = useState<number | null>(null);
  const pend = usePending();
  const narrow = useMedia("(max-width: 960px)");
  const replies = data?.replies ?? [];
  const cur = replies.find((r) => r.id === sel) ?? (narrow ? null : replies[0]) ?? null;
  useEffect(() => setSel(null), [filter]);

  async function patch(r: Reply, body: { category?: string | null; reviewed?: boolean }, done: string) {
    await pend.run(`r:${r.id}`, async () => {
      try {
        await api(`/api/replies/${r.id}`, { method: "PATCH", body });
        setData((d) => d && { replies: d.replies.map((x) => x.id === r.id ? { ...x, ...("category" in body ? { category: body.category ?? null, category_source: "manual" } : {}), ...("reviewed" in body ? { reviewed: body.reviewed ? 1 : 0 } : {}) } : x) });
        toast.success(done);
        void reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  const reading = cur && (
    <div className="card reading">
      <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <div className="row tight" style={{ minWidth: 0, flexWrap: "nowrap" }}>
          <Avatar name={cur.lead_org || cur.from_addr} size={40} />
          <div style={{ minWidth: 0 }}>
            <div className="row tight"><h3 style={{ fontSize: 16 }} className="truncate">{cur.lead_org || cur.from_addr}</h3>
              {cur.kind === "flagged" ? <Badge value="flagged" /> : <Badge value={cur.category} />}</div>
            <div className="card-sub">{cur.from_addr} · {fmtDate(cur.received_at)}</div>
            <div className="card-sub">{cur.campaign_name ? `${cur.campaign_name} · ` : ""}to {cur.mailbox_email}{cur.category_source ? ` · categorised by ${cur.category_source}` : ""}</div>
          </div>
        </div>
        <Button size="sm" variant={cur.reviewed ? "secondary" : "primary"} icon={cur.reviewed ? "undo" : "check"} pending={pend.is(`r:${cur.id}`)}
          onClick={() => patch(cur, { reviewed: !cur.reviewed }, cur.reviewed ? "Marked unreviewed" : "Marked reviewed")}>
          {cur.reviewed ? "Mark unreviewed" : "Mark reviewed"}
        </Button>
      </div>
      {cur.sent_emails && cur.sent_emails.length > 0 && (
        <details className="mt-4" style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: "10px 12px" }}>
          <summary className="small-text" style={{ cursor: "pointer", fontWeight: 550 }}>
            Original thread ({cur.sent_emails.length} sent {cur.sent_emails.length === 1 ? "email" : "emails"})
          </summary>
          <div className="stack mt-3" style={{ gap: 10 }}>
            {cur.sent_emails.map((s) => (
              <div key={s.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div className="row between small-text muted" style={{ marginBottom: 4 }}>
                  <span><strong>{s.kind === "followup" ? "Follow-up" : "First email"}</strong> · {s.subject || "(no subject)"}</span>
                  <span>{fmtDate(s.sent_at)}</span>
                </div>
                <div className="email-body" style={{ marginTop: 4 }}>{s.body}</div>
              </div>
            ))}
          </div>
        </details>
      )}
      <h3 className="mt-4">{cur.subject || "(no subject)"}</h3>
      <div className="email-body">{cur.body_text}</div>
      <div className="mt-4" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
        <div className="small-text muted mb-3" style={{ marginBottom: 8 }}>Category{cur.kind === "flagged" ? " · filing a flagged message makes it count as a reply" : ""}</div>
        <div className="cat-chips" role="radiogroup" aria-label="Category">
          {CATEGORIES.map(([v, label]) => (
            <button key={v} role="radio" aria-checked={cur.category === v} className={cur.category === v ? "on" : ""} disabled={pend.is(`r:${cur.id}`)}
              onClick={() => patch(cur, { category: cur.category === v ? null : v }, cur.category === v ? "Category cleared" : `Filed as ${label}`)}>{label}</button>
          ))}
        </div>
        <p className="muted small-text mt-3">Not interested and bounces go on the Suppression list automatically.</p>
      </div>
      {narrow && <Button className="mt-3" variant="ghost" icon="chevronRight" onClick={() => setSel(null)}>Back to the list</Button>}
    </div>
  );

  return (
    <div>
      <PageHeader title="Replies" subtitle="Inboxes are checked about every 90 seconds. A reply ticks email_reply on the sheet."
        actions={<Segmented label="Show" value={filter} onChange={setFilter} items={[{ key: "unreviewed", label: "Unreviewed" }, { key: "all", label: "All" }, { key: "flagged", label: "Flagged" }]} />} />
      <ErrorBar error={error} onRetry={() => void reload()} />
      {filter === "flagged" && <p className="muted small-text">Flagged = someone else at a company you emailed. Not counted until you give it a category.</p>}
      {!data && !error && <SkeletonCards n={3} h={70} />}
      {data && replies.length === 0 && (
        <div className="card"><EmptyState icon="inbox" title={filter === "unreviewed" ? "Inbox zero" : "Nothing here"}>
          {filter === "unreviewed" ? "Every reply has been reviewed. New ones show up here automatically." : "No messages match this view yet."}
        </EmptyState></div>
      )}
      {replies.length > 0 && (narrow && cur ? reading : (
        <div className="inbox">
          <div className="card list" role="listbox" aria-label="Replies">
            {replies.map((r) => (
              <button key={r.id} role="option" aria-selected={r.id === cur?.id} className={`list-item ${r.id === cur?.id ? "on" : ""}`} onClick={() => setSel(r.id)}>
                {!r.reviewed ? <span className="unread-dot" aria-label="Unreviewed" /> : <span style={{ width: 7 }} />}
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="row between" style={{ flexWrap: "nowrap" }}>
                    <span className="li-title truncate" style={{ fontWeight: r.reviewed ? 500 : 650 }}>{r.lead_org || r.from_addr}</span>
                    <span className="li-sub nowrap">{fmtRel(r.received_at)}</span>
                  </span>
                  <span className="li-sub truncate" style={{ display: "block" }}>{r.subject || "(no subject)"}</span>
                  <span className="row tight mt-2">{r.kind === "flagged" ? <Badge value="flagged" /> : <Badge value={r.category} />}</span>
                </span>
              </button>
            ))}
          </div>
          {!narrow && reading}
        </div>
      ))}
    </div>
  );
}
