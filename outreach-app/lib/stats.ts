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

function grouped(groupExpr: string, labelExpr: string, join = "", extraWhere = ""): StatRow[] {
  const and = extraWhere ? ` AND (${extraWhere})` : "";
  const sent = all<{ g: string; label: string; sent: number; bounced: number }>(
    `SELECT ${groupExpr} AS g, ${labelExpr} AS label,
       COUNT(DISTINCT e.lead_tab || '|' || e.lead_key) AS sent,
       COUNT(DISTINCT CASE WHEN e.status = 'bounced' THEN e.lead_tab || '|' || e.lead_key END) AS bounced
     FROM emails e ${join} WHERE e.status IN ('sent','bounced')${and} GROUP BY g`,
  );
  const rep = all<{ g: string; replied: number; positive: number }>(
    `SELECT ${groupExpr} AS g,
       COUNT(DISTINCT CASE WHEN ${REPLIED} THEN r.lead_tab || '|' || r.lead_key END) AS replied,
       COUNT(DISTINCT CASE WHEN ${REPLIED} AND r.category = 'interested' THEN r.lead_tab || '|' || r.lead_key END) AS positive
     FROM replies r JOIN emails e ON e.id = r.email_id ${join} WHERE 1=1${and} GROUP BY g`,
  );
  const byG = new Map(rep.map((r) => [r.g, r]));
  return sent.map((s) => ({ label: s.label, sent: s.sent, bounced: s.bounced, replied: byG.get(s.g)?.replied ?? 0, positive: byG.get(s.g)?.positive ?? 0 }));
}

export function campaignAbStats(campaignId: number): StatRow[] {
  return grouped(
    "e.variant",
    "'Variant ' || e.variant",
    "",
    `e.campaign_id = ${Number(campaignId)} AND e.kind = 'first'`,
  ).sort((a, b) => a.label.localeCompare(b.label));
}

export function stats() {
  const abCampaigns = all<{ id: number }>("SELECT id FROM campaigns WHERE ab_enabled = 1").map((r) => r.id);
  const hasVariantB = all<{ n: number }>("SELECT COUNT(*) AS n FROM emails WHERE variant = 'B' AND status IN ('sent','bounced')")[0]?.n > 0;
  const byVariant = abCampaigns.length || hasVariantB
    ? grouped(
        "e.campaign_id || '|' || e.variant",
        "c.name || ' · Variant ' || e.variant",
        "JOIN campaigns c ON c.id = e.campaign_id",
        "e.kind = 'first' AND (c.ab_enabled = 1 OR e.variant = 'B')",
      )
    : [];
  return {
    byCampaign: grouped("e.campaign_id", "c.name", "JOIN campaigns c ON c.id = e.campaign_id"),
    byMailbox: grouped("e.mailbox_id", "m.email", "JOIN mailboxes m ON m.id = e.mailbox_id"),
    byKind: grouped("e.kind", "CASE e.kind WHEN 'first' THEN 'First email' ELSE 'Follow-up' END"),
    byVariant,
    total: grouped("'all'", "'All campaigns'"),
    // replies to emails sent before this app existed (matched via the sheet's email_sent)
    preApp: all<{ replied: number; positive: number }>(
      `SELECT COUNT(DISTINCT CASE WHEN ${REPLIED} THEN r.lead_tab || '|' || r.lead_key END) AS replied,
              COUNT(DISTINCT CASE WHEN ${REPLIED} AND r.category = 'interested' THEN r.lead_tab || '|' || r.lead_key END) AS positive
       FROM replies r WHERE r.email_id IS NULL`,
    )[0],
  };
}
