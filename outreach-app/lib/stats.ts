// Per-Lead stats (a Lead counts once per group, however many emails it got).
import { all } from "./db.ts";

export interface StatRow {
  label: string;
  sent: number;
  bounced: number;
  replied: number;
  positive: number;
}

const REPLIED = "r.kind = 'reply' AND (r.category IS NULL OR r.category NOT IN ('out_of_office','bounce'))";

function grouped(groupExpr: string, labelExpr: string, join = ""): StatRow[] {
  const sent = all<{ g: string; label: string; sent: number; bounced: number }>(
    `SELECT ${groupExpr} AS g, ${labelExpr} AS label,
       COUNT(DISTINCT e.lead_tab || '|' || e.lead_key) AS sent,
       COUNT(DISTINCT CASE WHEN e.status = 'bounced' THEN e.lead_tab || '|' || e.lead_key END) AS bounced
     FROM emails e ${join} WHERE e.status IN ('sent','bounced') GROUP BY g`,
  );
  const rep = all<{ g: string; replied: number; positive: number }>(
    `SELECT ${groupExpr} AS g,
       COUNT(DISTINCT CASE WHEN ${REPLIED} THEN r.lead_tab || '|' || r.lead_key END) AS replied,
       COUNT(DISTINCT CASE WHEN ${REPLIED} AND r.category = 'interested' THEN r.lead_tab || '|' || r.lead_key END) AS positive
     FROM replies r JOIN emails e ON e.id = r.email_id ${join} GROUP BY g`,
  );
  const byG = new Map(rep.map((r) => [r.g, r]));
  return sent.map((s) => ({ label: s.label, sent: s.sent, bounced: s.bounced, replied: byG.get(s.g)?.replied ?? 0, positive: byG.get(s.g)?.positive ?? 0 }));
}

export function stats() {
  return {
    byCampaign: grouped("e.campaign_id", "c.name", "JOIN campaigns c ON c.id = e.campaign_id"),
    byMailbox: grouped("e.mailbox_id", "m.email", "JOIN mailboxes m ON m.id = e.mailbox_id"),
    byKind: grouped("e.kind", "CASE e.kind WHEN 'first' THEN 'First email' ELSE 'Follow-up' END"),
    total: grouped("'all'", "'All campaigns'"),
    // replies to emails sent before this app existed (matched via the sheet's email_sent)
    preApp: all<{ replied: number; positive: number }>(
      `SELECT COUNT(DISTINCT CASE WHEN ${REPLIED} THEN r.lead_tab || '|' || r.lead_key END) AS replied,
              COUNT(DISTINCT CASE WHEN ${REPLIED} AND r.category = 'interested' THEN r.lead_tab || '|' || r.lead_key END) AS positive
       FROM replies r WHERE r.email_id IS NULL`,
    )[0],
  };
}
