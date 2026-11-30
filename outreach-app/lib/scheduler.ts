// In-process background loop: send due emails, poll inboxes, flush sheet writes, run the Follow-up module.
import { all, type MailboxRow } from "./db.ts";
import { recoverInterrupted, sendDue } from "./sender.ts";
import { pollMailbox } from "./replies.ts";
import { flushSheetWrites } from "./sheetSync.ts";
import { expireFollowups, repairFollowups, runDailyPreparation } from "./followups.ts";

const TICK_MS = 15_000;
const g = globalThis as unknown as { __outreachScheduler?: { startedAt: string; lastTick: string | null; lastError: string | null } };

export function schedulerStatus() {
  return g.__outreachScheduler ?? null;
}

let busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  const state = g.__outreachScheduler!;
  try {
    await flushSheetWrites();
    await sendDue();

    const pollMs = Number(process.env.POLL_SECONDS || 90) * 1000;
    for (const mb of all<MailboxRow>("SELECT * FROM mailboxes WHERE status = 'ok'")) {
      if (mb.imap_last_poll && Date.now() - new Date(mb.imap_last_poll).getTime() < pollMs) continue;
      try {
        const n = await pollMailbox(mb);
        if (n) console.log(`[imap] ${mb.email}: ${n} new`);
      } catch (e) {
        console.warn(`[imap] ${mb.email}:`, (e as Error).message);
      }
    }

    const expired = expireFollowups();
    if (expired) console.log(`[followups] ${expired} expired`);
    const repaired = repairFollowups();
    if (repaired) console.log(`[followups] ${repaired} back to review`);
    const prepared = await runDailyPreparation();
    if (prepared !== null) console.log(`[followups] daily preparation: ${prepared} drafted`);
    state.lastError = null;
  } catch (e) {
    state.lastError = (e as Error).message;
    console.error("[scheduler]", e);
  } finally {
    state.lastTick = new Date().toISOString();
    busy = false;
  }
}

export function startScheduler(): void {
  if (g.__outreachScheduler) return;
  g.__outreachScheduler = { startedAt: new Date().toISOString(), lastTick: null, lastError: null };
  recoverInterrupted();
  setInterval(() => void tick(), TICK_MS);
  void tick();
  console.log("[scheduler] started");
}
