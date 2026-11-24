// Per-Mailbox day usage (ADR 0003, amended): the Daily limit only warns; an optional Hard cap holds
// emails back to the next day.
import { get } from "./db.ts";
import { DAY_MS, mayAddSend, pktDayStart, tomorrowWindow, type DayUsage } from "./schedule.ts";
import { followupWindow } from "./settings.ts";

export function dayUsage(mailboxId: number, now: Date): DayUsage & { plannedToday: number } {
  const start = pktDayStart(now);
  const tomorrow = new Date(start.getTime() + DAY_MS).toISOString();
  const r = get<{ total: number; followups: number; due: number; queued: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status IN ('sent','bounced') AND sent_at >= ? THEN 1 ELSE 0 END), 0) AS total,
       COALESCE(SUM(CASE WHEN status IN ('sent','bounced') AND sent_at >= ? AND kind = 'followup' THEN 1 ELSE 0 END), 0) AS followups,
       COALESCE(SUM(CASE WHEN status = 'scheduled' AND kind = 'followup' AND scheduled_at < ? THEN 1 ELSE 0 END), 0) AS due,
       COALESCE(SUM(CASE WHEN status IN ('scheduled','sending') AND scheduled_at < ? THEN 1 ELSE 0 END), 0) AS queued
     FROM emails WHERE mailbox_id = ?`,
    start.toISOString(), start.toISOString(), tomorrow, tomorrow, mailboxId,
  )!;
  return { total: r.total, followups: r.followups, followupsDueToday: r.due, plannedToday: r.total + r.queued };
}

/** Without a Hard cap everything sends (the Daily limit only warns). With one, the cap and the Follow-up share hold. */
export function maySend(kind: "first" | "followup", mb: { id: number; hard_cap: number | null; followup_share: number }, now: Date): boolean {
  if (mb.hard_cap == null) return true;
  return mayAddSend(kind, dayUsage(mb.id, now), mb.hard_cap, Math.min(mb.followup_share, mb.hard_cap));
}

/** Mailboxes whose sent + still-queued emails for today go above their Daily limit. */
export function overDailyLimit(mailboxes: { id: number; email: string; daily_limit: number; hard_cap: number | null }[], now: Date) {
  return mailboxes
    .map((m) => ({ email: m.email, planned: dayUsage(m.id, now).plannedToday, limit: m.daily_limit, hardCap: m.hard_cap }))
    .filter((m) => m.planned > m.limit);
}

/**
 * Next-day time for an email the Hard cap held back: Follow-ups land in tomorrow's sending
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
