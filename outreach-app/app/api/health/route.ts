import { handle } from "@/lib/http.ts";
import { providers } from "@/lib/llm.ts";
import { serviceAccountEmail, sheetsConfigured } from "@/lib/sheets.ts";
import { schedulerStatus } from "@/lib/scheduler.ts";
import { pendingSheetWrites } from "@/lib/sheetSync.ts";
import { all } from "@/lib/db.ts";
import { overDailyLimit } from "@/lib/dailyLimit.ts";

export const GET = handle(() => ({
  sheets: { configured: sheetsConfigured(), serviceAccount: serviceAccountEmail(), pendingWrites: pendingSheetWrites() },
  llm: providers().map((p) => `${p.name} (${p.models.join(", ")})`),
  scheduler: schedulerStatus(),
  appSecret: Boolean(process.env.APP_SECRET && process.env.APP_SECRET.length >= 16),
  mailboxErrors: all<{ email: string; last_error: string }>("SELECT email, last_error FROM mailboxes WHERE status = 'error'"),
  overDailyLimit: overDailyLimit(all("SELECT id, email, daily_limit, hard_cap FROM mailboxes"), new Date()),
}));
