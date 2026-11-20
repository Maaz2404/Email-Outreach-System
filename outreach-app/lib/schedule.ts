// Pure scheduling logic: equal split across Mailboxes, random intervals inside a period.

export type Rand = () => number;

/** Assign each email to the Mailbox with the fewest emails so far (equal split). */
export function assignEqually(
  emailIds: number[],
  mailboxIds: number[],
  existingCounts: Map<number, number> = new Map(),
): Map<number, number> {
  if (mailboxIds.length === 0) throw new Error("Campaign has no Mailboxes");
  const counts = new Map(mailboxIds.map((m) => [m, existingCounts.get(m) ?? 0]));
  const out = new Map<number, number>();
  for (const id of emailIds) {
    let best = mailboxIds[0];
    for (const m of mailboxIds) if ((counts.get(m) ?? 0) < (counts.get(best) ?? 0)) best = m;
    out.set(id, best);
    counts.set(best, (counts.get(best) ?? 0) + 1);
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

/** Per-Mailbox average daily volume over the period, for Mailboxes above the threshold. */
export function dailyVolumeWarnings(
  perMailbox: Map<number, number>,
  start: Date,
  end: Date,
  threshold: number,
): { mailboxId: number; perDay: number }[] {
  const days = Math.max((end.getTime() - start.getTime()) / 86_400_000, 1);
  const out: { mailboxId: number; perDay: number }[] = [];
  for (const [mailboxId, n] of perMailbox) {
    const perDay = Math.ceil(n / days);
    if (perDay > threshold) out.push({ mailboxId, perDay });
  }
  return out;
}

/** Retry delays for transient send failures: 5 min, then 30 min, then give up. */
export const RETRY_DELAYS_MIN = [5, 30];

export function nextRetryAt(attemptsSoFar: number, now: Date): Date | null {
  const d = RETRY_DELAYS_MIN[attemptsSoFar - 1];
  return d === undefined ? null : new Date(now.getTime() + d * 60_000);
}
