"use client";
import Link from "next/link";
import { fmtDate } from "./api";
import { Avatar } from "./avatar";
import { Badge, Meter } from "./ui";

export interface CampaignRow {
  id: number; name: string; status: string; method: string; drafts: number; queued: number; sent: number; replied: number;
  mailboxes: string | null; period_end: string | null;
}

export function CampaignCard({ c }: { c: CampaignRow }) {
  const total = c.drafts + c.queued + c.sent;
  const seg = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  const mbs = (c.mailboxes ?? "").split(", ").filter(Boolean);
  return (
    <Link href={`/campaigns/${c.id}`} className="card camp-card">
      <div className="row between" style={{ flexWrap: "nowrap" }}>
        <div className="grow">
          <div className="name truncate">{c.name}</div>
          <div className="card-sub">{c.method === "four_step" ? "4-step brief" : "Example-email brief"}{c.period_end ? ` · ends ${fmtDate(c.period_end)}` : ""}</div>
        </div>
        <Badge value={c.status} />
      </div>
      <div className="funnel">
        <div><div className="f-n">{c.drafts}</div><div className="f-l">Drafts</div></div>
        <div><div className="f-n">{c.queued}</div><div className="f-l">Queued</div></div>
        <div><div className="f-n">{c.sent}</div><div className="f-l">Sent</div></div>
        <div><div className="f-n" style={{ color: c.replied ? "var(--good)" : undefined }}>{c.replied ?? 0}</div><div className="f-l">Replied</div></div>
      </div>
      <div className="bar" aria-hidden="true">
        {c.drafts > 0 && <span className="b-draft" style={{ width: seg(c.drafts) }} />}
        {c.queued > 0 && <span className="b-queued" style={{ width: seg(c.queued) }} />}
        {c.sent > 0 && <span className="b-sent" style={{ width: seg(c.sent) }} />}
      </div>
      <div className="row between">
        <div className="mb-avatars">
          {mbs.length ? mbs.map((m) => <Avatar key={m} name={m} size={22} round />) : <span className="muted small-text">No mailbox yet</span>}
        </div>
        <span className="muted small-text">{mbs.length ? `${mbs.length} mailbox${mbs.length === 1 ? "" : "es"}` : ""}</span>
      </div>
    </Link>
  );
}

export interface MailboxUsage {
  id: number; email: string; status: string; daily_limit: number; hard_cap: number | null;
  sent_today: number; planned_today: number; followups_sent_today: number; followup_share: number;
}

export function UsageLine({ m }: { m: MailboxUsage }) {
  const queued = Math.max(0, m.planned_today - m.sent_today);
  const over = m.planned_today > m.daily_limit;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row between small-text">
        <span><strong className="num">{m.sent_today}</strong> sent · <span className="num">{queued}</span> queued</span>
        <span className={over ? "" : "muted"} style={over ? { color: "var(--warn)", fontWeight: 600 } : undefined}>
          {over ? "Over " : ""}limit {m.daily_limit}{m.hard_cap ? ` · cap ${m.hard_cap}` : ""}
        </span>
      </div>
      <Meter value={m.sent_today} queued={queued} limit={m.daily_limit} cap={m.hard_cap} />
    </div>
  );
}
