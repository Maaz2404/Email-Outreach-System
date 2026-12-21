// Follow-up module (ADR 0003, GLOSSARY.md): the Line-up of unanswered first emails, daily
// preparation of Follow-up drafts, confirmation into the sending window, removal and expiry.
import { all, get, run, tx, type EmailRow, type MailboxRow } from "./db.ts";
import { findLead, readLeadList, sheetsConfigured } from "./sheets.ts";
import { COL, isChecked } from "./sheetSchema.ts";
import { buildFollowupMessages, extractJson } from "./prompts.ts";
import { chat } from "./llm.ts";
import { rootOf, senderFirstName } from "./campaigns.ts";
import { isSuppressed } from "./suppression.ts";
import { dayUsage } from "./dailyLimit.ts";
import { DAY_MS, nextWindow, parseHm, pktDateKey, pktMinutes, randomTimes, tomorrowWindow } from "./schedule.ts";
import { followupSettings, followupWindow, getSetting, setSetting } from "./settings.ts";
import { businessWindows, DEFAULT_FALLBACK_TZ, randomTimesInWindows, resolveTimezone } from "./timezone.ts";

/** A first email joins the Line-up 3 days after it was sent... */
export const ELIGIBLE_AFTER_MS = 3 * DAY_MS;
/** ...and leaves it (no new drafts) once it is 7 days old... */
export const LINEUP_MAX_AGE_MS = 7 * DAY_MS;
/** ...shown as "last chance" in its final day... */
export const LAST_CHANCE_MS = 6 * DAY_MS;
/** ...and any prepared Follow-up still unsent when it is 8 days old is cancelled. */
export const EXPIRE_AT_MS = 8 * DAY_MS;
/** Daily automatic preparation, Pakistan time. */
export const DAILY_PREPARE_MIN = 10 * 60;

const PENDING = ["generating", "draft", "scheduled"];
const inList = (xs: string[]) => xs.map((x) => `'${x}'`).join(",");

// ---- Line-up ordering (pure) ----

const FIT_ORDER: Record<string, number> = { hot: 0, warm: 1, cold: 2 };
export function fitRank(fit: string): number {
  return FIT_ORDER[fit.trim().toLowerCase()] ?? 3;
}

export interface Orderable {
  emailId: number;
  fit: string;
  sentAt: string;
  rank: number | null;
}

const byFit = (a: Orderable, b: Orderable) => fitRank(a.fit) - fitRank(b.fit) || a.sentAt.localeCompare(b.sentAt) || a.emailId - b.emailId;

/**
 * Fit order (Hot → Warm → Cold, then oldest first), except that entries moved by hand keep their
 * manual order. Newcomers without a manual position take their Fit slot; the slots of manually
 * ordered entries are filled in their manual order.
 */
export function orderLineup<T extends Orderable>(items: T[]): T[] {
  const byDefault = [...items].sort(byFit);
  const manual = items.filter((i) => i.rank !== null).sort((a, b) => a.rank! - b.rank! || byFit(a, b));
  let k = 0;
  return byDefault.map((i) => (i.rank === null ? i : manual[k++]));
}

// ---- Line-up (reads the sheet for Fit and email_reply) ----

export interface LineupEntry extends Orderable {
  mailboxId: number;
  campaignId: number;
  campaignName: string;
  leadTab: string;
  leadOrg: string;
  leadName: string;
  toAddr: string;
  subject: string;
  ageDays: number;
  lastChance: boolean;
  frozenUntil: string | null;
}

export interface MailboxLineup {
  mailboxId: number;
  email: string;
  status: string;
  dailyLimit: number;
  followupShare: number;
  sentToday: number;
  followupsSentToday: number;
  /** Follow-ups drafted or confirmed and not yet sent */
  pending: number;
  /** how many of the top entries the next preparation drafts */
  cut: number;
  entries: LineupEntry[];
}

type Candidate = EmailRow & { rank: number | null; mark_frozen_until: string | null; campaign_name: string | null };

export function frozenStartMs(untilDate: string): number {
  return Date.parse(`${untilDate}T00:00:00+05:00`);
}

export function isFrozenDate(untilDate: string | null | undefined, now: Date = new Date()): boolean {
  return !!untilDate && pktDateKey(now) < untilDate;
}

function validateFreezeUntil(untilDate: string, now: Date): string {
  const s = (untilDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Pick a valid date (YYYY-MM-DD)");
  const ts = frozenStartMs(s);
  if (Number.isNaN(ts)) throw new Error("Invalid freeze date");
  if (s <= pktDateKey(now)) throw new Error("Freeze date must be after today");
  if (ts > now.getTime() + 180 * DAY_MS) throw new Error("Pick a freeze date within the next 6 months");
  return s;
}

function candidates(now: Date, mode: "active" | "removed" | "frozen"): Candidate[] {
  const todayPkt = pktDateKey(now);
  const newest = new Date(now.getTime() - ELIGIBLE_AFTER_MS).toISOString();
  const oldest = new Date(now.getTime() - (mode === "removed" ? EXPIRE_AT_MS : LINEUP_MAX_AGE_MS)).toISOString();
  const rows = all<Candidate>(
    `SELECT e.*, f.rank AS rank, f.frozen_until AS mark_frozen_until, c.name AS campaign_name
     FROM emails e
     LEFT JOIN followup_marks f ON f.email_id = e.id
     LEFT JOIN campaigns c ON c.id = e.campaign_id
     WHERE e.kind = 'first' AND e.status = 'sent' AND e.mailbox_id IS NOT NULL
       AND COALESCE(f.removed, 0) = ?
       AND NOT EXISTS (SELECT 1 FROM emails x WHERE x.kind = 'followup' AND x.lead_tab = e.lead_tab AND x.lead_key = e.lead_key AND x.status != 'cancelled')
       AND NOT EXISTS (SELECT 1 FROM replies r WHERE r.kind = 'reply' AND COALESCE(r.category, '') != 'out_of_office'
                       AND ((r.lead_tab = e.lead_tab AND r.lead_key = e.lead_key) OR r.from_addr = e.to_addr))`,
    mode === "removed" ? 1 : 0,
  );
  return rows.filter((r) => {
    const fu = r.mark_frozen_until;
    if (mode === "removed") return !!r.sent_at && r.sent_at > oldest;
    if (mode === "frozen") return !!fu && fu > todayPkt;
    // active: not currently frozen
    if (fu && fu > todayPkt) return false;
    if (fu) {
      // Previously frozen and now unfrozen: give a full 7-day window starting from its unfreeze date.
      const unfrozenMs = frozenStartMs(fu);
      return !Number.isNaN(unfrozenMs) && now.getTime() - unfrozenMs < LINEUP_MAX_AGE_MS;
    }
    return !!r.sent_at && r.sent_at > oldest && r.sent_at <= newest;
  });
}

/** Fit and email_reply from the sheet, per Lead. A sheet that can't be read just leaves Fit blank. */
async function sheetFacts(rows: Candidate[]): Promise<Map<number, { fit: string; replied: boolean }>> {
  const out = new Map<number, { fit: string; replied: boolean }>();
  if (!sheetsConfigured()) return out;
  for (const tab of new Set(rows.map((r) => r.lead_tab))) {
    try {
      const list = await readLeadList(tab);
      for (const r of rows.filter((x) => x.lead_tab === tab)) {
        const lead = findLead(list, r.lead_key);
        if (lead) out.set(r.id, { fit: lead.fields[COL.fit] ?? "", replied: isChecked(lead.fields[COL.emailReply]) });
      }
    } catch (e) {
      console.warn(`[followups] reading ${tab}:`, (e as Error).message);
    }
  }
  return out;
}

function toEntry(r: Candidate, fit: string, now: Date): LineupEntry {
  const sentMs = new Date(r.sent_at!).getTime();
  const age = now.getTime() - sentMs;
  const effStart = r.mark_frozen_until && !isFrozenDate(r.mark_frozen_until, now)
    ? Math.max(sentMs, frozenStartMs(r.mark_frozen_until))
    : sentMs;
  return {
    emailId: r.id, mailboxId: r.mailbox_id!, campaignId: r.campaign_id, campaignName: r.campaign_name ?? "",
    leadTab: r.lead_tab, leadOrg: r.lead_org, leadName: r.lead_name,
    toAddr: r.to_addr, subject: r.subject, sentAt: r.sent_at!, fit, rank: r.rank,
    ageDays: Math.floor(age / DAY_MS), lastChance: now.getTime() - effStart >= LAST_CHANCE_MS,
    frozenUntil: r.mark_frozen_until,
  };
}

export async function lineup(now: Date = new Date()): Promise<{ mailboxes: MailboxLineup[]; removed: LineupEntry[]; frozenLineup: LineupEntry[] }> {
  const todayPkt = pktDateKey(now);
  const rows = candidates(now, "active").filter((r) => !isSuppressed(r.to_addr));
  const removedRows = candidates(now, "removed");
  const frozenRows = candidates(now, "frozen").filter((r) => !isSuppressed(r.to_addr));
  const facts = await sheetFacts([...rows, ...removedRows, ...frozenRows]);
  const entries = rows.filter((r) => !facts.get(r.id)?.replied).map((r) => toEntry(r, facts.get(r.id)?.fit ?? "", now));

  const mailboxes = all<MailboxRow>("SELECT * FROM mailboxes ORDER BY id").map((mb): MailboxLineup => {
    const usage = dayUsage(mb.id, now);
    const pending = get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM emails
       WHERE kind = 'followup' AND mailbox_id = ? AND status IN (${inList(PENDING)})
         AND (frozen_until IS NULL OR frozen_until <= ?)`,
      mb.id, todayPkt,
    )!.n;
    return {
      mailboxId: mb.id, email: mb.email, status: mb.status, dailyLimit: mb.daily_limit, followupShare: mb.followup_share,
      sentToday: usage.total, followupsSentToday: usage.followups, pending,
      cut: Math.max(0, mb.followup_share - pending - usage.followups),
      entries: orderLineup(entries.filter((e) => e.mailboxId === mb.id)),
    };
  });
  const removed = removedRows.map((r) => toEntry(r, facts.get(r.id)?.fit ?? "", now));
  const frozenLineup = frozenRows.filter((r) => !facts.get(r.id)?.replied).map((r) => toEntry(r, facts.get(r.id)?.fit ?? "", now));
  return { mailboxes: mailboxes.filter((m) => m.entries.length || m.pending || m.followupsSentToday || m.status === "ok"), removed, frozenLineup };
}

// ---- Line-up actions ----

function firstEmail(id: number): EmailRow {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", id);
  if (!e || e.kind !== "first") throw new Error("Not a first email");
  return e;
}

function setRank(emailId: number, rank: number | null): void {
  run(
    "INSERT INTO followup_marks (email_id, rank) VALUES (?, ?) ON CONFLICT(email_id) DO UPDATE SET rank = excluded.rank",
    emailId, rank,
  );
}

/** Move one entry up or down its Mailbox's Line-up; the whole visible order becomes manual. */
export async function moveInLineup(emailId: number, direction: "up" | "down", now: Date = new Date()): Promise<void> {
  const e = firstEmail(emailId);
  const list = (await lineup(now)).mailboxes.find((m) => m.mailboxId === e.mailbox_id)?.entries ?? [];
  const i = list.findIndex((x) => x.emailId === emailId);
  if (i === -1) throw new Error("That email is not in the Line-up");
  const j = direction === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  tx(() => list.forEach((x, k) => setRank(x.emailId, k)));
}

/** Back to Fit order for one Mailbox. */
export function resetLineupOrder(mailboxId: number): void {
  run("UPDATE followup_marks SET rank = NULL WHERE email_id IN (SELECT id FROM emails WHERE mailbox_id = ?)", mailboxId);
}

/** Removed from follow-up: never offered again; any Follow-up waiting for it is cancelled. */
export function removeFromFollowup(emailId: number): void {
  const e = firstEmail(emailId);
  tx(() => {
    run(
      "INSERT INTO followup_marks (email_id, removed, rank) VALUES (?, 1, NULL) ON CONFLICT(email_id) DO UPDATE SET removed = 1, rank = NULL",
      emailId,
    );
    run(
      `UPDATE emails SET status = 'cancelled', last_error = 'removed from follow-up'
       WHERE kind = 'followup' AND lead_tab = ? AND lead_key = ? AND status IN (${inList(PENDING)})`,
      e.lead_tab, e.lead_key,
    );
  });
}

/** Undo a removal while the first email is still young enough to be followed up. */
export function restoreToFollowup(emailId: number, now: Date = new Date()): void {
  const e = firstEmail(emailId);
  if (!e.sent_at || now.getTime() - new Date(e.sent_at).getTime() >= EXPIRE_AT_MS) throw new Error("Too old to follow up now");
  run("UPDATE followup_marks SET removed = 0 WHERE email_id = ?", emailId);
}

/** Freeze selected Line-up entries (first emails) until a Pakistan-time date (YYYY-MM-DD). */
export function freezeLineup(emailIds: number[], untilDate: string, now: Date = new Date()): number {
  const until = validateFreezeUntil(untilDate, now);
  const uniq = [...new Set(emailIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return 0;
  return tx(() => {
    let n = 0;
    for (const id of uniq) {
      const e = get<EmailRow>("SELECT * FROM emails WHERE id = ? AND kind = 'first' AND status = 'sent'", id);
      if (!e) continue;
      run(
        "INSERT INTO followup_marks (email_id, frozen_until) VALUES (?, ?) ON CONFLICT(email_id) DO UPDATE SET frozen_until = excluded.frozen_until",
        id, until,
      );
      n++;
    }
    return n;
  });
}

/** Unfreeze selected Line-up entries immediately (gives them a fresh 7-day window starting today). */
export function unfreezeLineup(emailIds: number[], now: Date = new Date()): number {
  const today = pktDateKey(now);
  const uniq = [...new Set(emailIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return 0;
  return tx(() => {
    let n = 0;
    for (const id of uniq) {
      n += run("UPDATE followup_marks SET frozen_until = ? WHERE email_id = ? AND frozen_until IS NOT NULL", today, id).changes;
    }
    return n;
  });
}

/** Freeze selected To-review follow-up drafts until a Pakistan-time date (YYYY-MM-DD). */
export function freezeFollowups(followupIds: number[], untilDate: string, now: Date = new Date()): number {
  const until = validateFreezeUntil(untilDate, now);
  const uniq = [...new Set(followupIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return 0;
  return tx(() => {
    let n = 0;
    for (const id of uniq) {
      n += run("UPDATE emails SET frozen_until = ? WHERE id = ? AND kind = 'followup' AND status IN ('draft','generating')", until, id).changes;
    }
    return n;
  });
}

/** Unfreeze selected To-review follow-up drafts immediately (gives them a fresh 8-day window starting today). */
export function unfreezeFollowups(followupIds: number[], now: Date = new Date()): number {
  const today = pktDateKey(now);
  const uniq = [...new Set(followupIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return 0;
  return tx(() => {
    let n = 0;
    for (const id of uniq) {
      n += run("UPDATE emails SET frozen_until = ? WHERE id = ? AND kind = 'followup' AND frozen_until IS NOT NULL", today, id).changes;
    }
    return n;
  });
}

// ---- Preparing drafts ----

/** Draft Follow-ups for the top of each Mailbox's Line-up, up to its cut. Returns how many. */
export async function prepareFollowups(now: Date = new Date(), mailboxId?: number): Promise<number> {
  const { mailboxes } = await lineup(now);
  const ids = tx(() => {
    const out: number[] = [];
    for (const m of mailboxes) {
      if (mailboxId !== undefined && m.mailboxId !== mailboxId) continue;
      for (const entry of m.entries.slice(0, m.cut)) {
        const parent = get<EmailRow>("SELECT * FROM emails WHERE id = ?", entry.emailId)!;
        const taken = get(
          "SELECT 1 FROM emails WHERE kind = 'followup' AND lead_tab = ? AND lead_key = ? AND status != 'cancelled'",
          parent.lead_tab, parent.lead_key,
        );
        if (taken) continue;
        const root = rootOf(parent);
        out.push(
          run(
            `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_row, lead_org, lead_name, lead_location, to_addr, subject, body, status, prepared)
             VALUES (?, ?, 'followup', ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'generating', 1)`,
            parent.campaign_id, parent.mailbox_id, parent.id, parent.lead_tab, parent.lead_key, parent.lead_row, parent.lead_org,
            parent.lead_name, parent.lead_location ?? "", parent.to_addr, /^re:/i.test(root.subject) ? root.subject : `Re: ${root.subject}`,
          ).lastInsertRowid,
        );
      }
    }
    return out;
  });
  void generateFollowups(ids);
  return ids.length;
}

let queue: number[] = [];
let working = false;

/** Background LLM drafting, one at a time (the UI polls). */
export async function generateFollowups(ids: number[]): Promise<void> {
  queue.push(...ids);
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      await draftOne(id).catch((e) =>
        run("UPDATE emails SET status = 'draft', last_error = ? WHERE id = ? AND status = 'generating'", `Drafting failed: ${(e as Error).message}`.slice(0, 500), id),
      );
    }
  } finally {
    working = false;
  }
}

async function draftOne(id: number): Promise<void> {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", id);
  if (!e || e.status !== "generating" || !e.parent_email_id) return;
  const root = rootOf(e);
  const content = await chat(buildFollowupMessages(followupSettings().prompt, { subject: root.subject, body: root.body }, senderFirstName()), { temperature: 0.8 });
  const out = extractJson<{ body?: string }>(content);
  if (!out?.body) throw new Error("LLM did not return a body JSON");
  run("UPDATE emails SET body = ?, status = 'draft', last_error = NULL WHERE id = ? AND status = 'generating'", String(out.body).trim(), id);
}

function followup(id: number): EmailRow {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", id);
  if (!e || e.kind !== "followup") throw new Error("Not a Follow-up");
  return e;
}

export function regenerateFollowup(id: number): void {
  const e = followup(id);
  if (!["draft", "scheduled"].includes(e.status)) throw new Error("Only unsent Follow-ups can be regenerated");
  run("UPDATE emails SET status = 'generating', scheduled_at = NULL, last_error = NULL WHERE id = ?", id);
  void generateFollowups([id]);
}

// ---- Confirming ----

export type SendDay = "today" | "tomorrow";
/** When confirmed Follow-ups go out: today's or tomorrow's sending window, a custom interval, or auto 9-5 in each lead's timezone. */
export type SendWhen = SendDay | { date: string; from: string; to: string } | { autoTz: true; fallbackTz?: string };

/** Fill in lead_location from parent email or Google Sheet for follow-up drafts that don't have it yet. */
export async function backfillFollowupLocations(ids: number[] | "all"): Promise<void> {
  const drafts = all<EmailRow>("SELECT * FROM emails WHERE kind = 'followup' AND status = 'draft' AND lead_location = ''")
    .filter((e) => ids === "all" || ids.includes(e.id));
  if (drafts.length === 0) return;
  const stillMissing: EmailRow[] = [];
  for (const d of drafts) {
    const pLoc = d.parent_email_id ? (get<{ lead_location: string }>("SELECT lead_location FROM emails WHERE id = ?", d.parent_email_id)?.lead_location ?? "").trim() : "";
    if (pLoc) run("UPDATE emails SET lead_location = ? WHERE id = ?", pLoc, d.id);
    else stillMissing.push(d);
  }
  if (stillMissing.length === 0 || !sheetsConfigured()) return;
  for (const tab of new Set(stillMissing.map((m) => m.lead_tab))) {
    try {
      const list = await readLeadList(tab);
      for (const m of stillMissing.filter((x) => x.lead_tab === tab)) {
        const lead = findLead(list, m.lead_key);
        const loc = (lead?.fields[COL.location] ?? "").trim();
        if (loc) run("UPDATE emails SET lead_location = ? WHERE id = ?", loc, m.id);
      }
    } catch { /* sheet unavailable: fall back gracefully */ }
  }
}

/**
 * The interval to spread confirmed Follow-ups over. "today" is the rest of today's sending window
 * (tomorrow's once it has ended); "tomorrow" is tomorrow's whole window; a custom interval is a
 * Pakistan-time date with from/to times, clipped to start no earlier than now.
 */
export function sendInterval(when: Exclude<SendWhen, { autoTz: true }>, now: Date = new Date()): { start: Date; end: Date } {
  const { startMin, endMin } = followupWindow();
  if (when === "tomorrow") return tomorrowWindow(now, startMin, endMin);
  if (when === "today") return nextWindow(now, startMin, endMin);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(when.date ?? "")) throw new Error("Pick a date for the custom interval");
  const from = parseHm(when.from ?? ""), to = parseHm(when.to ?? "");
  if (to <= from) throw new Error("The interval must end after it starts");
  const day = Date.parse(`${when.date}T00:00:00+05:00`);
  if (Number.isNaN(day)) throw new Error("Invalid date");
  const end = new Date(day + to * 60_000);
  if (end.getTime() <= now.getTime() + 5 * 60_000) throw new Error("That interval has already passed");
  if (day > now.getTime() + 14 * DAY_MS) throw new Error("Pick a date within the next two weeks");
  return { start: new Date(Math.max(day + from * 60_000, now.getTime())), end };
}

/** Confirm drafts: each Mailbox's spread at random times over the chosen interval (see sendInterval). */
export function confirmFollowups(ids: number[] | "all", now: Date = new Date(), when: SendWhen = "today"): number {
  const todayPkt = pktDateKey(now);
  const drafts = all<EmailRow>(
    "SELECT * FROM emails WHERE kind = 'followup' AND status = 'draft' AND body != '' AND (frozen_until IS NULL OR frozen_until <= ?) ORDER BY id",
    todayPkt,
  ).filter((e) => ids === "all" || ids.includes(e.id));

  if (typeof when === "object" && "autoTz" in when && when.autoTz) {
    const fallbackTz = when.fallbackTz || DEFAULT_FALLBACK_TZ;
    const horizon = new Date(now.getTime() + 48 * 3_600_000);
    // Group by (mailbox_id, resolved_tz) so each lead gets 9:00-17:00 local time without collisions.
    const groups = new Map<string, { tz: string; items: EmailRow[] }>();
    for (const d of drafts) {
      const loc = d.lead_location || (d.parent_email_id ? get<{ lead_location: string }>("SELECT lead_location FROM emails WHERE id = ?", d.parent_email_id)?.lead_location ?? "" : "");
      const { tz } = resolveTimezone(loc, fallbackTz);
      const key = `${d.mailbox_id}|${tz}`;
      const g = groups.get(key) ?? { tz, items: [] };
      g.items.push(d);
      groups.set(key, g);
    }
    const planned: { id: number; at: Date }[] = [];
    for (const { tz, items } of groups.values()) {
      const wins = businessWindows(now, horizon, tz, 9, 17).filter((w) => w.end.getTime() - w.start.getTime() >= 5 * 60_000);
      if (wins.length === 0) throw new Error(`No upcoming 9:00–17:00 business-hours window found for ${tz}`);
      const win = wins[0];
      const times = randomTimesInWindows(items.length, [win]);
      items.forEach((d, i) => planned.push({ id: d.id, at: times[i] }));
    }
    tx(() => {
      for (const p of planned) {
        run("UPDATE emails SET status = 'scheduled', scheduled_at = ?, last_error = NULL WHERE id = ?", p.at.toISOString(), p.id);
      }
    });
    return drafts.length;
  }

  const win = sendInterval(when as Exclude<SendWhen, { autoTz: true }>, now);
  // drafted follow-ups are cancelled once their first email is 8 days old (or 8 days after unfreezing): don't schedule past that
  const late = drafts.filter((d) => {
    if (!d.prepared || !d.parent_email_id) return false;
    const p = get<{ sent_at: string | null }>("SELECT sent_at FROM emails WHERE id = ?", d.parent_email_id);
    if (!p?.sent_at) return false;
    const baseMs = d.frozen_until ? Math.max(Date.parse(p.sent_at), frozenStartMs(d.frozen_until)) : Date.parse(p.sent_at);
    return baseMs + EXPIRE_AT_MS < win.end.getTime();
  });
  if (late.length) {
    throw new Error(`${late.length === 1 ? "1 follow-up" : `${late.length} follow-ups`} would expire before that interval ends (first email turns 8 days old). Pick an earlier time.`);
  }
  const byMailbox = new Map<number, number[]>();
  for (const d of drafts) byMailbox.set(d.mailbox_id!, [...(byMailbox.get(d.mailbox_id!) ?? []), d.id]);
  tx(() => {
    for (const list of byMailbox.values()) {
      const times = randomTimes(list.length, win.start, win.end);
      list.forEach((id, i) => run("UPDATE emails SET status = 'scheduled', scheduled_at = ?, last_error = NULL WHERE id = ?", times[i].toISOString(), id));
    }
  });
  return drafts.length;
}

export function unconfirmFollowup(id: number): void {
  followup(id);
  run("UPDATE emails SET status = 'draft', scheduled_at = NULL WHERE id = ? AND status = 'scheduled'", id);
}

// ---- Expiry and the daily run ----

/**
 * A Follow-up is never 'confirmed': the Follow-up module confirms it straight into its sending
 * window. Anything stuck there (an older Campaign bug confirmed Follow-up drafts by mistake) goes
 * back to review instead of waiting for a time nothing would ever give it.
 */
export function repairFollowups(): number {
  return run("UPDATE emails SET status = 'draft', scheduled_at = NULL WHERE kind = 'followup' AND status = 'confirmed'").changes;
}

/** Cancel prepared Follow-ups still unsent once their first email is 8 days old (frozen drafts are protected until 8 days after unfreezing). */
export function expireFollowups(now: Date = new Date()): number {
  const todayPkt = pktDateKey(now);
  const pending = all<EmailRow & { parent_sent_at: string | null }>(
    `SELECT e.*, p.sent_at AS parent_sent_at
     FROM emails e LEFT JOIN emails p ON p.id = e.parent_email_id
     WHERE e.kind = 'followup' AND e.prepared = 1 AND e.status IN (${inList(PENDING)})`,
  );
  const expiredIds = pending
    .filter((e) => {
      if (e.frozen_until && e.frozen_until > todayPkt) return false; // frozen: never expire
      if (!e.parent_sent_at) return false;
      const baseMs = e.frozen_until ? Math.max(Date.parse(e.parent_sent_at), frozenStartMs(e.frozen_until)) : Date.parse(e.parent_sent_at);
      return baseMs + EXPIRE_AT_MS <= now.getTime();
    })
    .map((e) => e.id);
  if (expiredIds.length === 0) return 0;
  return tx(() => {
    let n = 0;
    for (const id of expiredIds) {
      n += run("UPDATE emails SET status = 'cancelled', last_error = 'expired: first email is 8 days old' WHERE id = ?", id).changes;
    }
    return n;
  });
}

/** Called every scheduler tick: once per Pakistan day, at or after 10:00, prepare drafts. */
export async function runDailyPreparation(now: Date = new Date()): Promise<number | null> {
  if (pktMinutes(now) < DAILY_PREPARE_MIN) return null;
  const today = pktDateKey(now);
  if (getSetting("followup_last_prepare") === today) return null;
  setSetting("followup_last_prepare", today);
  return prepareFollowups(now);
}

// ---- Review list ----

export type FollowupView = EmailRow & {
  mailbox_email: string | null;
  campaign_name: string | null;
  parent_sent_at: string | null;
  parent_subject: string | null;
  parent_body: string | null;
  resolved_tz: string | null;
};

/** Follow-ups waiting for review or sending, plus the last 7 days of sent/failed ones. */
export function followupReview(now: Date = new Date()): FollowupView[] {
  const since = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  return all<Omit<FollowupView, "resolved_tz"> & { parent_location: string | null }>(
    `SELECT e.*, m.email AS mailbox_email, c.name AS campaign_name, p.sent_at AS parent_sent_at, p.subject AS parent_subject, p.body AS parent_body, p.lead_location AS parent_location
     FROM emails e
     LEFT JOIN mailboxes m ON m.id = e.mailbox_id
     LEFT JOIN campaigns c ON c.id = e.campaign_id
     LEFT JOIN emails p ON p.id = e.parent_email_id
     WHERE e.kind = 'followup'
       AND (e.status IN ('generating','draft','scheduled','sending') OR (e.status IN ('sent','bounced','failed') AND COALESCE(e.sent_at, e.created_at) >= ?))
     ORDER BY CASE e.status WHEN 'generating' THEN 0 WHEN 'draft' THEN 1 WHEN 'scheduled' THEN 2 WHEN 'sending' THEN 3 ELSE 4 END,
              COALESCE(e.scheduled_at, e.sent_at, e.created_at)`,
    since,
  ).map(({ parent_location, ...row }) => {
    const loc = row.lead_location || parent_location || "";
    return { ...row, resolved_tz: loc ? resolveTimezone(loc).tz : null };
  });
}
