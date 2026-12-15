"use client";
import { useData } from "@/components/api";
import { EmptyState, ErrorBar, PageHeader, Skeleton, Stat } from "@/components/ui";

interface Row { label: string; sent: number; bounced: number; replied: number; positive: number }
interface Stats { byCampaign: Row[]; byMailbox: Row[]; byKind: Row[]; byVariant?: Row[]; total: Row[]; preApp: { replied: number; positive: number } }

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "–");
const rate = (n: number, d: number) => (d ? n / d : 0);

function Table({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="card table-card">
      <div className="card-head"><h3>{title}</h3></div>
      <div className="table-scroll free">
        <table>
          <thead>
            <tr><th>{title.replace("By ", "")}</th><th className="num">Emailed</th><th className="num">Bounced</th><th className="num">Replied</th><th className="num">Reply rate</th><th className="num">Positive</th><th className="num">Positive rate</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const delivered = r.sent - r.bounced;
              return (
                <tr key={r.label}>
                  <td className="cell-strong">{r.label}</td>
                  <td className="num">{r.sent}</td>
                  <td className="num">{r.bounced} <span className="muted">({pct(r.bounced, r.sent)})</span></td>
                  <td className="num">{r.replied}</td>
                  <td className="num"><strong>{pct(r.replied, delivered)}</strong></td>
                  <td className="num">{r.positive}</td>
                  <td className="num">{pct(r.positive, delivered)}</td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">No sends yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Bars({ rows }: { rows: Row[] }) {
  const max = Math.max(0.0001, ...rows.map((r) => rate(r.replied, r.sent - r.bounced)));
  return (
    <div className="card card-pad">
      <h3>Reply rate by campaign</h3>
      <div className="card-sub mb-3">Replies over delivered emails, per lead.</div>
      {rows.length === 0 ? <span className="muted">No sends yet.</span> : rows.map((r) => {
        const v = rate(r.replied, r.sent - r.bounced);
        return (
          <div key={r.label} className="hbar">
            <span className="truncate small-text" title={r.label}>{r.label}</span>
            <span className="track"><span className="fill" style={{ display: "block", width: `${(v / max) * 100}%` }} /></span>
            <span className="num small-text" style={{ textAlign: "right" }}>{pct(r.replied, r.sent - r.bounced)}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function StatsPage() {
  const { data, error, reload } = useData<Stats>("/api/stats", 60_000);
  const t = data?.total[0];
  const delivered = t ? t.sent - t.bounced : 0;
  return (
    <div>
      <PageHeader title="Stats" subtitle="Counted per lead, not per email. Rates are over delivered (emailed minus bounced). Opens are not tracked." />
      <ErrorBar error={error} onRetry={() => void reload()} />
      <div className="stats">
        {!data ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={86} r={10} />) : <>
          <Stat label="Leads emailed" value={t?.sent ?? 0} hint={`${delivered} delivered`} />
          <Stat label="Reply rate" value={pct(t?.replied ?? 0, delivered)} tone="accent" hint={`${t?.replied ?? 0} replied`} />
          <Stat label="Positive rate" value={pct(t?.positive ?? 0, delivered)} tone={t?.positive ? "good" : undefined} hint={`${t?.positive ?? 0} interested`} />
          <Stat label="Bounce rate" value={pct(t?.bounced ?? 0, t?.sent ?? 0)} tone={t && t.sent && t.bounced / t.sent > 0.05 ? "bad" : undefined} hint={`${t?.bounced ?? 0} bounced`} />
        </>}
      </div>
      {data && (data.total.length === 0 || !t?.sent) && (
        <div className="card mb-3"><EmptyState icon="chart" title="No sends yet">Stats fill in as soon as the first campaign starts sending.</EmptyState></div>
      )}
      {data && (
        <div className="stack" style={{ gap: 16 }}>
          <Bars rows={data.byCampaign} />
          <Table title="By campaign" rows={data.byCampaign} />
          {data.byVariant && data.byVariant.length > 0 && <Table title="By A/B variant" rows={data.byVariant} />}
          <div className="grid2">
            <Table title="By mailbox" rows={data.byMailbox} />
            <Table title="By email type" rows={data.byKind} />
          </div>
          <p className="muted small-text">Replies to emails sent before this app (matched via the sheet’s email_sent): {data.preApp?.replied ?? 0} replied, {data.preApp?.positive ?? 0} positive. Out-of-office replies and bounces never count as replies.</p>
        </div>
      )}
    </div>
  );
}
