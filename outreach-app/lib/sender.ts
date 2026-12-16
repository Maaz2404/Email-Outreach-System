// Sends one due email and records the outcome (DB + sheet tracking fields).
import { all, get, run, nowIso, type EmailRow, type MailboxRow } from "./db.ts";
import { appendToSent, buildRaw, classifySendError, sendRaw } from "./mail.ts";
import { loadAttachmentsForEmail } from "./attachments.ts";
import { campaignSignature } from "./campaigns.ts";
import { isValidEmail, normalizeEmail } from "./leadIdentity.ts";
import { nextRetryAt } from "./schedule.ts";
import { addSuppression, isSuppressed } from "./suppression.ts";
import { markMailboxError } from "./mailboxes.ts";
import { queueLeadUpdate } from "./sheetSync.ts";
import { COL } from "./sheetSchema.ts";
import { deferredTime, maySend } from "./dailyLimit.ts";

function threadOf(e: EmailRow): { inReplyTo: string | null; references: string[] } {
  const chain: string[] = [];
  let cur: EmailRow | undefined = e;
  while (cur?.parent_email_id) {
    cur = get<EmailRow>("SELECT * FROM emails WHERE id = ?", cur.parent_email_id);
    if (cur?.message_id) chain.unshift(cur.message_id);
  }
  return { inReplyTo: chain[chain.length - 1] ?? null, references: chain };
}

export async function sendEmail(e: EmailRow): Promise<"sent" | "retry" | "failed" | "bounced" | "skipped"> {
  const mb = get<MailboxRow>("SELECT * FROM mailboxes WHERE id = ?", e.mailbox_id ?? -1);
  if (!mb || mb.status !== "ok") return "skipped";

  if (isSuppressed(e.to_addr)) {
    run("UPDATE emails SET status = 'cancelled', last_error = 'suppressed' WHERE id = ?", e.id);
    return "skipped";
  }
  if (e.kind === "first") {
    const dup = get("SELECT 1 FROM emails WHERE to_addr = ? AND id != ? AND status IN ('sending','sent','bounced')", e.to_addr, e.id);
    if (dup) {
      run("UPDATE emails SET status = 'cancelled', last_error = 'address already emailed' WHERE id = ?", e.id);
      return "skipped";
    }
  }

  // claim it (guards against a second tick picking the same row)
  if (run("UPDATE emails SET status = 'sending' WHERE id = ? AND status = 'scheduled'", e.id).changes === 0) return "skipped";

  const { inReplyTo, references } = threadOf(e);
  const attachments = loadAttachmentsForEmail(e.campaign_id, e.kind);
  const signature = campaignSignature(e.campaign_id, e.variant) || mb.signature;
  let raw: Buffer;
  let messageId: string;
  try {
    ({ raw, messageId } = await buildRaw(mb, { to: e.to_addr, subject: e.subject, text: e.body, inReplyTo, references, attachments, signature }));
    await sendRaw(mb, e.to_addr, raw);
  } catch (err) {
    const kind = classifySendError(err);
    const msg = (err as Error).message.slice(0, 500);
    if (kind === "auth") {
      markMailboxError(mb.id, `Login failed: ${msg}`);
      run("UPDATE emails SET status = 'scheduled', last_error = ? WHERE id = ?", msg, e.id);
      return "skipped";
    }
    if (kind === "bounce") {
      run("UPDATE emails SET status = 'bounced', last_error = ?, sent_at = ? WHERE id = ?", msg, nowIso(), e.id);
      addSuppression(e.to_addr, "bounce (rejected at send)");
      return "bounced";
    }
    if (kind === "transient") {
      const attempts = e.attempts + 1;
      const retryAt = nextRetryAt(attempts, new Date());
      if (retryAt) {
        run("UPDATE emails SET status = 'scheduled', attempts = ?, scheduled_at = ?, last_error = ? WHERE id = ?", attempts, retryAt.toISOString(), msg, e.id);
        return "retry";
      }
    }
    run("UPDATE emails SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?", msg, e.id);
    return "failed";
  }

  run("UPDATE emails SET status = 'sent', sent_at = ?, message_id = ?, last_error = NULL WHERE id = ?", nowIso(), messageId, e.id);
  queueLeadUpdate(e.lead_tab, e.lead_key, e.lead_row, { [e.kind === "first" ? COL.emailSent : COL.followupSent]: true });
  if (mb.save_to_sent) await appendToSent(mb, raw).catch((err) => console.warn(`append to Sent failed for ${mb.email}:`, (err as Error).message));
  return "sent";
}

/**
 * One due email per healthy Mailbox per tick keeps spacing honest. Going over the Daily limit
 * only warns; an email the Mailbox's Hard cap (if set) can't take today moves to tomorrow and the
 * next due one is tried instead.
 */
export async function sendDue(now: Date = new Date()): Promise<void> {
  const due = all<EmailRow & { hard_cap: number | null; followup_share: number }>(
    `SELECT e.*, m.hard_cap, m.followup_share FROM emails e
     JOIN campaigns c ON c.id = e.campaign_id
     JOIN mailboxes m ON m.id = e.mailbox_id
     WHERE e.status = 'scheduled' AND e.scheduled_at <= ? AND m.status = 'ok'
       AND (c.status = 'running' OR e.kind = 'followup')
     ORDER BY e.scheduled_at`,
    now.toISOString(),
  );
  const seen = new Set<number>();
  for (const e of due) {
    if (seen.has(e.mailbox_id!)) continue;
    if (!maySend(e.kind, { id: e.mailbox_id!, hard_cap: e.hard_cap, followup_share: e.followup_share }, now)) {
      run(
        "UPDATE emails SET scheduled_at = ?, deferrals = deferrals + 1 WHERE id = ? AND status = 'scheduled'",
        deferredTime(e.kind, now).toISOString(), e.id,
      );
      console.log(`[send] #${e.id} ${e.to_addr}: hard cap reached, moved to tomorrow`);
      continue;
    }
    seen.add(e.mailbox_id!);
    try {
      const r = await sendEmail(e);
      console.log(`[send] #${e.id} ${e.to_addr}: ${r}`);
    } catch (err) {
      console.error(`[send] #${e.id} crashed:`, err);
    }
  }
}

/** Send a test copy of an email (with links, signature, and attachments) to your own address. */
export async function sendTestEmail(
  emailId: number,
  toAddr: string,
  opts?: { mailboxId?: number; subject?: string; body?: string },
): Promise<{ from: string; to: string; attachments: number }> {
  const to = normalizeEmail(toAddr);
  if (!isValidEmail(to)) throw new Error("Enter a valid recipient email address");
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", emailId);
  if (!e) throw new Error("Email not found");
  let mb: MailboxRow | undefined;
  if (opts?.mailboxId) {
    mb = get<MailboxRow>("SELECT * FROM mailboxes WHERE id = ?", opts.mailboxId);
  } else if (e.mailbox_id) {
    mb = get<MailboxRow>("SELECT * FROM mailboxes WHERE id = ?", e.mailbox_id);
  } else {
    mb = get<MailboxRow>(
      `SELECT m.* FROM campaign_mailboxes cm JOIN mailboxes m ON m.id = cm.mailbox_id
       WHERE cm.campaign_id = ? AND m.status = 'ok' ORDER BY m.id LIMIT 1`,
      e.campaign_id,
    ) ?? get<MailboxRow>("SELECT * FROM mailboxes WHERE status = 'ok' ORDER BY id LIMIT 1");
  }
  if (!mb) throw new Error("No healthy mailbox available to send the test email");
  const subject = (opts?.subject ?? e.subject).trim() || "(no subject)";
  const body = (opts?.body ?? e.body).trim();
  if (!body) throw new Error("Email body is empty");
  const attachments = loadAttachmentsForEmail(e.campaign_id, e.kind);
  const signature = campaignSignature(e.campaign_id, e.variant) || mb.signature;
  const { raw } = await buildRaw(mb, {
    to,
    subject: `[TEST] ${subject}`,
    text: body,
    attachments,
    signature,
  });
  await sendRaw(mb, to, raw);
  return { from: mb.email, to, attachments: attachments.length };
}

/** An email left in 'sending' by a crash may or may not have gone out: never resend blindly. */
export function recoverInterrupted(): void {
  run(
    "UPDATE emails SET status = 'failed', last_error = 'Interrupted while sending: check the Mailbox Sent folder before retrying' WHERE status = 'sending'",
  );
  run("UPDATE emails SET status = 'draft', last_error = 'Drafting was interrupted: regenerate' WHERE status = 'generating'");
}
