// Pure scheduling logic: equal split across Mailboxes, random intervals inside a period.

export type Rand = () => number;

/**
 * Assign each email across Mailboxes according to their positive integer weights (default equal).
 * Uses exact integer deficit against target share so e.g. 60:40 across 10 emails gives 6 and 4,
 * whether confirmed in one batch or one by one.
 */
export function assignEqually(
  emailIds: number[],
  mailboxIds: number[],
  existingCounts: Map<number, number> = new Map(),
  weights?: Map<number, number>,
): Map<number, number> {
  if (mailboxIds.length === 0) throw new Error("Campaign has no Mailboxes");
  const w = new Map(mailboxIds.map((m) => [m, Math.max(1, Math.round(weights?.get(m) ?? 1))]));
  const totalWeight = [...w.values()].reduce((a, b) => a + b, 0);
  const counts = new Map(mailboxIds.map((m) => [m, existingCounts.get(m) ?? 0]));
  let totalAssigned = [...counts.values()].reduce((a, b) => a + b, 0);
  const out = new Map<number, number>();
  for (const id of emailIds) {
    const nextTotal = totalAssigned + 1;
    let best = mailboxIds[0];
    let bestScore = nextTotal * w.get(best)! - (counts.get(best) ?? 0) * totalWeight;
    for (const m of mailboxIds) {
      const score = nextTotal * w.get(m)! - (counts.get(m) ?? 0) * totalWeight;
      if (score > bestScore) {
        best = m;
        bestScore = score;
      }
    }
    out.set(id, best);
    counts.set(best, (counts.get(best) ?? 0) + 1);
    totalAssigned = nextTotal;
  }
  return out;
}

/**
 * Spread n sends across [start, end): the period is cut into n equal slots and each send lands
 * at a random point in the first 80% of its slot, so gaps are random but never collide.
 */
export function randomTimes(n: number, start: Date, end: Date, rand: Rand = Math.random): Date[] {
  const span = end.getTime() - start.getTime();
  if (span <= 0) throw new Error("Period end must be after its start");
  if (n === 0) return [];
  const slot = span / n;
  return Array.from({ length: n }, (_, i) => new Date(start.getTime() + slot * i + rand() * slot * 0.8));
}

/** Per-Mailbox average daily volume over the period, for Mailboxes above their threshold (the Daily limit). */
export function dailyVolumeWarnings(
  perMailbox: Map<number, number>,
  start: Date,
  end: Date,
  threshold: (mailboxId: number) => number,
): { mailboxId: number; perDay: number; limit: number }[] {
  const days = Math.max((end.getTime() - start.getTime()) / DAY_MS, 1);
  const out: { mailboxId: number; perDay: number; limit: number }[] = [];
  for (const [mailboxId, n] of perMailbox) {
    const perDay = Math.ceil(n / days);
    const limit = threshold(mailboxId);
    if (perDay > limit) out.push({ mailboxId, perDay, limit });
  }
  return out;
}

// ---- Pakistan-time days, sending window and Daily limit (ADR 0003) ----

export const DAY_MS = 86_400_000;
/** Pakistan has no daylight saving: always UTC+5. */
const PKT_OFFSET_MS = 5 * 3_600_000;

/** The UTC instant at which the Pakistan-time day containing `now` began. */
export function pktDayStart(now: Date): Date {
  const local = now.getTime() + PKT_OFFSET_MS;
  return new Date(local - (((local % DAY_MS) + DAY_MS) % DAY_MS) - PKT_OFFSET_MS);
}

/** Pakistan-time calendar date, e.g. "2026-11-23". */
export function pktDateKey(now: Date): string {
  return new Date(now.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes since Pakistan-time midnight. */
export function pktMinutes(now: Date): number {
  return Math.floor((now.getTime() - pktDayStart(now).getTime()) / 60_000);
}

/** "13:00" → 780. Throws on anything that isn't HH:MM. */
export function parseHm(s: string): number {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  if (!m) throw new Error(`Invalid time "${s}" (use HH:MM)`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * The part of the sending window still ahead: today's window from now if it hasn't ended,
 * otherwise tomorrow's whole window. Window times are Pakistan time, in minutes.
 */
export function nextWindow(now: Date, startMin: number, endMin: number): { start: Date; end: Date } {
  if (endMin <= startMin) throw new Error("Sending window must end after it starts");
  let day = pktDayStart(now);
  if (now.getTime() >= day.getTime() + endMin * 60_000) day = new Date(day.getTime() + DAY_MS);
  const start = new Date(Math.max(day.getTime() + startMin * 60_000, now.getTime()));
  return { start, end: new Date(day.getTime() + endMin * 60_000) };
}

/** Tomorrow's sending window (Pakistan time). */
export function tomorrowWindow(now: Date, startMin: number, endMin: number): { start: Date; end: Date } {
  const day = new Date(pktDayStart(now).getTime() + DAY_MS);
  return { start: new Date(day.getTime() + startMin * 60_000), end: new Date(day.getTime() + endMin * 60_000) };
}

/** What one Mailbox has used of today's Daily limit. */
export interface DayUsage {
  /** emails sent today (first emails + Follow-ups) */
  total: number;
  /** Follow-ups sent today */
  followups: number;
  /** confirmed Follow-ups still due today: their slots are held from first emails */
  followupsDueToday: number;
}

/**
 * Daily limit rule: Follow-ups may use up to the Follow-up share; first emails get the rest of the
 * Daily limit, minus slots held for Follow-ups still due today.
 */
export function mayAddSend(kind: "first" | "followup", u: DayUsage, dailyLimit: number, followupShare: number): boolean {
  if (u.total >= dailyLimit) return false;
  if (kind === "followup") return u.followups < followupShare;
  const held = Math.max(0, Math.min(followupShare - u.followups, u.followupsDueToday));
  return u.total + held < dailyLimit;
}

/** Retry delays for transient send failures: 5 min, then 30 min, then give up. */
export const RETRY_DELAYS_MIN = [5, 30];

export function nextRetryAt(attemptsSoFar: number, now: Date): Date | null {
  const d = RETRY_DELAYS_MIN[attemptsSoFar - 1];
  return d === undefined ? null : new Date(now.getTime() + d * 60_000);
}
