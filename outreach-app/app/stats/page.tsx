"use client";
import { useData } from "@/components/api";
import { ErrorBar } from "@/components/ui";

interface Row { label: string; sent: number; bounced: number; replied: number; positive: number }
interface Stats { byCampaign: Row[]; byMailbox: Row[]; byKind: Row[]; total: Row[]; preApp: { replied: number; positive: number } }

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "–");

function Table({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr><th>{title.replace("By ", "")}</th><th>Leads emailed</th><th>Bounced</th><th>Replied</th><th>Reply rate</th><th>Positive</th><th>Positive rate</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const delivered = r.sent - r.bounced;
            return (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="stat-num">{r.sent}</td>
                <td className="stat-num">{r.bounced} <span className="muted">({pct(r.bounced, r.sent)})</span></td>
                <td className="stat-num">{r.replied}</td>
                <td className="stat-num"><strong>{pct(r.replied, delivered)}</strong></td>
                <td className="stat-num">{r.positive}</td>
                <td className="stat-num">{pct(r.positive, delivered)}</td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">No sends yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

export default function StatsPage() {
  const { data, error } = useData<Stats>("/api/stats", 60_000);
  return (
    <div>
      <h1>Stats</h1>
      <ErrorBar error={error} />
      <p className="muted small-text">Counted per Lead, not per email. Rates are over delivered (emailed minus bounced). Positive = replies categorised “interested”. Out-of-office replies and bounces never count as replies. Opens are not tracked.</p>
      {data && (
        <>
          <Table title="Overall" rows={data.total} />
          <Table title="By campaign" rows={data.byCampaign} />
          <Table title="By mailbox" rows={data.byMailbox} />
          <Table title="By email type" rows={data.byKind} />
          <p className="muted small-text" style={{ marginTop: 16 }}>Replies to emails sent before this app (matched via the sheet’s email_sent): {data.preApp?.replied ?? 0} replied, {data.preApp?.positive ?? 0} positive.</p>
        </>
      )}
    </div>
  );
}
