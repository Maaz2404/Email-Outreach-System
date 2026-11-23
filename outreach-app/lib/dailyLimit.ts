// Daily limit per Mailbox (ADR 0003): what a Mailbox has used today, and where a deferred email goes.
import { get } from "./db.ts";
import { DAY_MS, mayAddSend, pktDayStart, tomorrowWindow, type DayUsage } from "./schedule.ts";
import { followupWindow } from "./settings.ts";

export function dayUsage(mailboxId: number, now: Date): DayUsage {
  const start = pktDayStart(now);
  const tomorrow = new Date(start.getTime() + DAY_MS).toISOString();
  const r = get<{ total: number; followups: number; due: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status IN ('sent','bounced') AND sent_at >= ? THEN 1 ELSE 0 END), 0) AS total,
       COALESCE(SUM(CASE WHEN status IN ('sent','bounced') AND sent_at >= ? AND kind = 'followup' THEN 1 ELSE 0 END), 0) AS followups,
       COALESCE(SUM(CASE WHEN status = 'scheduled' AND kind = 'followup' AND scheduled_at < ? THEN 1 ELSE 0 END), 0) AS due
     FROM emails WHERE mailbox_id = ?`,
    start.toISOString(), start.toISOString(), tomorrow, mailboxId,
  )!;
  return { total: r.total, followups: r.followups, followupsDueToday: r.due };
}

export function maySend(kind: "first" | "followup", mb: { id: number; daily_limit: number; followup_share: number }, now: Date): boolean {
  return mayAddSend(kind, dayUsage(mb.id, now), mb.daily_limit, mb.followup_share);
}

/**
 * Next-day time for an email the Daily limit held back: Follow-ups land in tomorrow's sending
 * window, first emails anywhere in tomorrow (Campaigns have no window).
 */
export function deferredTime(kind: "first" | "followup", now: Date, rand: () => number = Math.random): Date {
  if (kind === "followup") {
    const { startMin, endMin } = followupWindow();
    const w = tomorrowWindow(now, startMin, endMin);
    return new Date(w.start.getTime() + rand() * (w.end.getTime() - w.start.getTime()));
  }
  const day = pktDayStart(now).getTime() + DAY_MS;
  return new Date(day + rand() * DAY_MS);
}
