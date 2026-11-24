"use client";
import Link from "next/link";
import { useData } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { CampaignCard, UsageLine, type CampaignRow, type MailboxUsage } from "@/components/cards";
import { Icon, type IconName } from "@/components/icons";
import { Badge, EmptyState, PageHeader, Skeleton, Stat } from "@/components/ui";

interface Row { label: string; sent: number; bounced: number; replied: number; positive: number }
interface Stats { total: Row[] }
interface Health { counts?: { drafts: number; followups: number; replies: number } }

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "–");

export default function Overview() {
  const { data: stats } = useData<Stats>("/api/stats", 60_000);
  const { data: camps } = useData<{ campaigns: CampaignRow[] }>("/api/campaigns", 30_000);
  const { data: mbs } = useData<{ mailboxes: MailboxUsage[] }>("/api/mailboxes", 30_000);
  const { data: health } = useData<Health>("/api/health", 30_000);

  const t = stats?.total[0];
  const delivered = t ? t.sent - t.bounced : 0;
  const sentToday = mbs?.mailboxes.reduce((n, m) => n + m.sent_today, 0) ?? 0;
  const queuedToday = mbs?.mailboxes.reduce((n, m) => n + Math.max(0, m.planned_today - m.sent_today), 0) ?? 0;
  const active = (camps?.campaigns ?? []).filter((c) => c.status !== "archived");
  const counts = health?.counts;
  const todo: { n: number; label: string; href: string; icon: IconName }[] = counts ? [
    { n: counts.replies, label: "replies to review", href: "/replies", icon: "inbox" },
    { n: counts.drafts, label: "first-email drafts waiting", href: "/campaigns", icon: "send" },
    { n: counts.followups, label: "follow-ups to review", href: "/followups", icon: "repeat" },
  ] : [];
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div>
      <PageHeader title="Overview" subtitle={today}
        actions={<>
          <Link className="btn" href="/leads"><Icon name="users" />Leads</Link>
          <Link className="btn primary" href="/campaigns"><Icon name="plus" />New campaign</Link>
        </>} />

      <div className="stats">
        {!stats || !mbs ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={86} r={10} />) : <>
          <Stat label="Leads emailed" value={t?.sent ?? 0} hint={`${delivered} delivered`} />
          <Stat label="Reply rate" value={pct(t?.replied ?? 0, delivered)} tone="accent" hint={`${t?.replied ?? 0} replied`} />
          <Stat label="Positive replies" value={t?.positive ?? 0} tone={t?.positive ? "good" : undefined} hint={`${pct(t?.positive ?? 0, delivered)} of delivered`} />
          <Stat label="Bounce rate" value={pct(t?.bounced ?? 0, t?.sent ?? 0)} tone={t && t.sent && t.bounced / t.sent > 0.05 ? "bad" : undefined} hint={`${t?.bounced ?? 0} bounced`} />
          <Stat label="Sending today" value={sentToday} hint={`${queuedToday} more queued`} />
        </>}
      </div>

      <div className="overview-grid">
        <section>
          <div className="row between" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>Active campaigns</h2>
            <Link href="/campaigns" className="small-text">All campaigns →</Link>
          </div>
          {!camps ? <div className="cards"><Skeleton h={170} r={14} /><Skeleton h={170} r={14} /></div>
            : active.length === 0 ? (
              <div className="card"><EmptyState icon="send" title="No campaigns yet" action={<Link className="btn primary" href="/campaigns">Create one</Link>}>
                A campaign holds the drafting brief, the mailboxes it sends from and its send period.
              </EmptyState></div>
            ) : <div className="cards">{active.slice(0, 4).map((c) => <CampaignCard key={c.id} c={c} />)}</div>}
        </section>

        <aside className="stack">
          <div className="card">
            <div className="card-head"><h3>Needs your attention</h3></div>
            <div className="card-body" style={{ padding: 8 }}>
              {!counts ? <div style={{ padding: 10 }}><Skeleton h={14} /><div className="mt-3" /><Skeleton h={14} w="70%" /></div>
                : todo.every((x) => x.n === 0) ? <div className="row muted" style={{ padding: "10px 10px" }}><Icon name="check" style={{ color: "var(--good)" }} />You’re all caught up.</div>
                : todo.filter((x) => x.n > 0).map((x) => (
                  <Link key={x.href} href={x.href} className="list-item" style={{ borderBottom: "none", borderRadius: 8, alignItems: "center" }}>
                    <span className="empty-icon" style={{ width: 32, height: 32, margin: 0, borderRadius: 8 }}><Icon name={x.icon} /></span>
                    <span className="grow"><strong className="num">{x.n}</strong> {x.label}</span>
                    <Icon name="chevronRight" className="muted" />
                  </Link>
                ))}
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Mailboxes today</h3><Link href="/mailboxes" className="small-text">Manage →</Link></div>
            <div className="card-body stack">
              {!mbs ? <Skeleton h={40} /> : mbs.mailboxes.length === 0 ? <span className="muted">No mailboxes connected.</span>
                : mbs.mailboxes.map((m) => (
                  <div key={m.id} className="stack" style={{ gap: 8 }}>
                    <div className="row between" style={{ flexWrap: "nowrap" }}>
                      <span className="row tight truncate" style={{ flexWrap: "nowrap" }}><Avatar name={m.email} size={22} round /><span className="truncate small-text">{m.email}</span></span>
                      {m.status !== "ok" && <Badge value={m.status} />}
                    </div>
                    <UsageLine m={m} />
                  </div>
                ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
