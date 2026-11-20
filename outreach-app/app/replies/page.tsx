"use client";
import { useState } from "react";
import { api, fmtDate, useData } from "@/components/api";
import { Badge, ErrorBar } from "@/components/ui";

interface Reply {
  id: number; kind: "reply" | "bounce" | "flagged"; from_addr: string; subject: string; body_text: string; received_at: string;
  category: string | null; category_source: string | null; reviewed: number; lead_org: string | null; mailbox_email: string; campaign_name: string | null;
}
const CATEGORIES = ["interested", "not_now", "not_interested", "wrong_person", "out_of_office", "bounce"];

export default function RepliesPage() {
  const [filter, setFilter] = useState<"all" | "unreviewed" | "flagged">("unreviewed");
  const { data, error, reload } = useData<{ replies: Reply[] }>(`/api/replies?filter=${filter}`, 60_000);
  const [err, setErr] = useState<string | null>(null);

  async function patch(id: number, body: object) {
    try {
      await api(`/api/replies/${id}`, { method: "PATCH", body });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div>
      <div className="row between">
        <h1>Replies</h1>
        <div className="row">
          {(["unreviewed", "all", "flagged"] as const).map((f) => (
            <button key={f} className={filter === f ? "primary" : ""} onClick={() => setFilter(f)}>{f === "flagged" ? "Same-domain (flagged)" : f}</button>
          ))}
        </div>
      </div>
      <ErrorBar error={error || err} onClose={() => setErr(null)} />
      <p className="muted small-text">Inboxes are checked every ~90 s. A reply ticks email_reply on the sheet; not-interested and bounces go on the Suppression list. Flagged = someone else at a company you emailed; not counted until you give it a category.</p>
      {data?.replies.map((r) => (
        <div key={r.id} className="email-card" style={{ opacity: r.reviewed ? 0.75 : 1 }}>
          <div className="row between">
            <div>
              <strong>{r.lead_org || r.from_addr}</strong> <span className="muted">· {r.from_addr}</span>{" "}
              {r.kind === "flagged" ? <span className="badge warn">flagged</span> : <Badge value={r.category} />}
              {r.category_source && <span className="muted small-text"> ({r.category_source})</span>}
            </div>
            <div className="row">
              <span className="meta">{r.campaign_name ? `${r.campaign_name} · ` : ""}{r.mailbox_email} · {fmtDate(r.received_at)}</span>
              <select value={r.category ?? ""} onChange={(e) => patch(r.id, { category: e.target.value || null })} aria-label="Category">
                <option value="">unclassified</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
              </select>
              <button className="small" onClick={() => patch(r.id, { reviewed: !r.reviewed })}>{r.reviewed ? "Mark unreviewed" : "Mark reviewed"}</button>
            </div>
          </div>
          <details><summary className="small-text">{r.subject || "(no subject)"}</summary><div className="email-body">{r.body_text}</div></details>
        </div>
      ))}
      {data?.replies.length === 0 && <p className="muted">Nothing here.</p>}
    </div>
  );
}
