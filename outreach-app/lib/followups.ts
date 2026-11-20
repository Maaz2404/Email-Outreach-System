// Automatic follow-ups. Built but NOT exposed in the UI yet (docs/scope.md): a campaign only uses
// this when campaigns.auto_followups = 1 and followup_max > 0, which nothing in the UI sets.
// Drafts land as status 'draft' (kind 'followup') and still need confirming before they send.
import { all, get, run, type CampaignRow, type EmailRow } from "./db.ts";
import { findLead, readLeadList } from "./sheets.ts";
import { buildFollowupMessages, extractJson } from "./prompts.ts";
import { chat } from "./llm.ts";
import { rootOf, senderFirstName } from "./campaigns.ts";
import { isSuppressed } from "./suppression.ts";

export async function createDueFollowupDrafts(): Promise<number> {
  const campaigns = all<CampaignRow>("SELECT * FROM campaigns WHERE status = 'running' AND auto_followups = 1 AND followup_max > 0");
  let created = 0;
  for (const c of campaigns) {
    const cutoff = new Date(Date.now() - c.followup_wait_days * 86_400_000).toISOString();
    // latest sent email per lead in this campaign, old enough, no reply, nothing pending
    const candidates = all<EmailRow>(
      `SELECT e.* FROM emails e
       WHERE e.campaign_id = ? AND e.status = 'sent' AND e.sent_at <= ?
         AND NOT EXISTS (SELECT 1 FROM emails x WHERE x.parent_email_id = e.id)
         AND NOT EXISTS (SELECT 1 FROM replies r WHERE r.lead_tab = e.lead_tab AND r.lead_key = e.lead_key AND r.kind = 'reply')`,
      c.id, cutoff,
    );
    for (const e of candidates) {
      const root = rootOf(e);
      const count = get<{ n: number }>("SELECT COUNT(*) AS n FROM emails WHERE lead_tab = ? AND lead_key = ? AND kind = 'followup' AND campaign_id = ? AND status != 'cancelled'", e.lead_tab, e.lead_key, c.id)!.n;
      if (count >= c.followup_max || isSuppressed(e.to_addr)) continue;
      const lead = findLead(await readLeadList(e.lead_tab), e.lead_key);
      if (!lead) continue;
      try {
        const out = extractJson<{ subject?: string; body?: string }>(
          await chat(buildFollowupMessages(c.followup_brief, lead.fields, { subject: root.subject, body: root.body }, senderFirstName())),
        );
        if (!out?.body) continue;
        run(
          `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_row, lead_org, lead_name, to_addr, subject, body, status)
           VALUES (?, ?, 'followup', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
          c.id, e.mailbox_id, e.id, e.lead_tab, e.lead_key, e.lead_row, e.lead_org, e.lead_name, e.to_addr,
          /^re:/i.test(root.subject) ? root.subject : `Re: ${root.subject}`, String(out.body).trim(),
        );
        created++;
      } catch (err) {
        console.warn(`[followups] #${e.id}:`, (err as Error).message);
      }
    }
  }
  return created;
}
