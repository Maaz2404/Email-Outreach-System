import { handle } from "@/lib/http.ts";
import { providers } from "@/lib/llm.ts";
import { serviceAccountEmail, sheetsConfigured } from "@/lib/sheets.ts";
import { schedulerStatus } from "@/lib/scheduler.ts";
import { pendingSheetWrites } from "@/lib/sheetSync.ts";
import { all, get } from "@/lib/db.ts";
import { overDailyLimit } from "@/lib/dailyLimit.ts";

export const GET = handle(() => ({
  sheets: { configured: sheetsConfigured(), serviceAccount: serviceAccountEmail(), pendingWrites: pendingSheetWrites() },
  llm: providers().map((p) => `${p.name} (${p.models.join(", ")})`),
  scheduler: schedulerStatus(),
  appSecret: Boolean(process.env.APP_SECRET && process.env.APP_SECRET.length >= 16),
  mailboxErrors: all<{ email: string; last_error: string }>("SELECT email, last_error FROM mailboxes WHERE status = 'error'"),
  overDailyLimit: overDailyLimit(all("SELECT id, email, daily_limit, hard_cap FROM mailboxes"), new Date()),
  counts: get<{ drafts: number; followups: number; replies: number }>(
    `SELECT
       (SELECT COUNT(*) FROM emails e JOIN campaigns c ON c.id = e.campaign_id WHERE e.kind = 'first' AND e.status IN ('draft','generating') AND c.status != 'archived') AS drafts,
       (SELECT COUNT(*) FROM emails WHERE kind = 'followup' AND status IN ('draft','generating')) AS followups,
       (SELECT COUNT(*) FROM replies WHERE reviewed = 0) AS replies`,
  ),
}));
