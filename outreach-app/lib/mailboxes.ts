import { all, get, run, type MailboxRow } from "./db.ts";
import { encrypt } from "./crypto.ts";
import { isValidEmail, normalizeEmail } from "./leadIdentity.ts";
import { testMailbox } from "./mail.ts";
import { dayUsage } from "./dailyLimit.ts";

export const PRESETS = {
  hostinger: { smtp_host: "smtp.hostinger.com", smtp_port: 465, smtp_secure: 1, imap_host: "imap.hostinger.com", imap_port: 993, save_to_sent: 1 },
  gmail: { smtp_host: "smtp.gmail.com", smtp_port: 465, smtp_secure: 1, imap_host: "imap.gmail.com", imap_port: 993, save_to_sent: 0 },
} as const;

export type PublicMailbox = Omit<MailboxRow, "password_enc" | "imap_password_enc"> & {
  has_imap_password: boolean;
  campaigns: { id: number; name: string }[]; sent_today: number; followups_sent_today: number; planned_today: number;
};

export function listMailboxes(): PublicMailbox[] {
  return all<Omit<PublicMailbox, "campaigns" | "has_imap_password"> & { password_enc?: string; imap_password_enc?: string | null; campaigns_json: string }>(
    `SELECT m.*,
       (SELECT json_group_array(json_object('id', c.id, 'name', c.name)) FROM campaign_mailboxes cm JOIN campaigns c ON c.id = cm.campaign_id
        WHERE cm.mailbox_id = m.id AND c.status != 'archived') AS campaigns_json
     FROM mailboxes m
     ORDER BY m.id`,
  ).map(({ password_enc: _, imap_password_enc, campaigns_json, ...rest }) => {
    const u = dayUsage(rest.id, new Date());
    return { ...rest, has_imap_password: Boolean(imap_password_enc), campaigns: JSON.parse(campaigns_json || "[]"), sent_today: u.total, followups_sent_today: u.followups, planned_today: u.plannedToday };
  });
}

export function getMailbox(id: number): MailboxRow | undefined {
  return get<MailboxRow>("SELECT * FROM mailboxes WHERE id = ?", id);
}

export interface MailboxInput {
  label?: string;
  email?: string;
  display_name?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_secure?: boolean | number;
  imap_host?: string;
  imap_port?: number;
  username?: string;
  password?: string;
  separate_imap?: boolean;
  imap_username?: string | null;
  imap_password?: string | null;
  signature?: string;
  save_to_sent?: boolean | number;
  daily_limit?: number;
  followup_share?: number;
  hard_cap?: number | string | null;
}

/** Daily limit (warning level) 1-500; Follow-up share up to it; Hard cap blank (none) or 1-500. */
function limits(i: MailboxInput, current: { daily_limit: number; followup_share: number; hard_cap: number | null } = { daily_limit: 30, followup_share: 15, hard_cap: null }) {
  const daily_limit = Number(i.daily_limit ?? current.daily_limit);
  const followup_share = Number(i.followup_share ?? current.followup_share);
  const rawCap = i.hard_cap === undefined ? current.hard_cap : i.hard_cap;
  const hard_cap = rawCap === null || rawCap === "" ? null : Number(rawCap);
  if (!Number.isInteger(daily_limit) || daily_limit < 1 || daily_limit > 500) throw new Error("Daily limit must be a whole number from 1 to 500");
  if (!Number.isInteger(followup_share) || followup_share < 0 || followup_share > daily_limit) throw new Error("Follow-up share must be from 0 up to the Daily limit");
  if (hard_cap !== null && (!Number.isInteger(hard_cap) || hard_cap < 1 || hard_cap > 500)) throw new Error("Hard cap must be blank (no cap) or a whole number from 1 to 500");
  return { daily_limit, followup_share, hard_cap };
}

function resolveImapCredentials(
  i: MailboxInput,
  current?: Pick<MailboxRow, "imap_username" | "imap_password_enc">,
): { imap_username: string | null; imap_password_enc: string | null } {
  if (i.separate_imap === false) {
    return { imap_username: null, imap_password_enc: null };
  }
  if (i.separate_imap === true) {
    const imap_username = (i.imap_username ?? current?.imap_username ?? "").trim();
    if (!imap_username) throw new Error("IMAP email is required when separate IMAP settings are enabled");
    const imap_password_enc = i.imap_password ? encrypt(i.imap_password) : (current?.imap_password_enc ?? null);
    if (!imap_password_enc) throw new Error("IMAP password (app password) is required when separate IMAP settings are enabled");
    return { imap_username, imap_password_enc };
  }
  const imap_username = i.imap_username !== undefined ? (i.imap_username?.trim() || null) : (current?.imap_username ?? null);
  const imap_password_enc =
    i.imap_password === null ? null : i.imap_password ? encrypt(i.imap_password) : (current?.imap_password_enc ?? null);
  return { imap_username, imap_password_enc };
}

export function createMailbox(i: MailboxInput): number {
  const email = normalizeEmail(i.email ?? "");
  if (!isValidEmail(email)) throw new Error("Invalid email address");
  if (!i.password) throw new Error("Password (app password) is required");
  for (const f of ["smtp_host", "imap_host"] as const) if (!i[f]) throw new Error(`${f} is required`);
  const l = limits(i);
  const imapCreds = resolveImapCredentials(i);
  return run(
    `INSERT INTO mailboxes (label, email, display_name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, username, password_enc, imap_username, imap_password_enc, signature, save_to_sent, daily_limit, followup_share, hard_cap)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    i.label || email, email, i.display_name || "Maaz Ahmad", i.smtp_host!, Number(i.smtp_port ?? 465), i.smtp_secure === false || i.smtp_secure === 0 ? 0 : 1,
    i.imap_host!, Number(i.imap_port ?? 993), i.username || email, encrypt(i.password), imapCreds.imap_username, imapCreds.imap_password_enc, (i.signature ?? "").trim(), i.save_to_sent ? 1 : 0,
    l.daily_limit, l.followup_share, l.hard_cap,
  ).lastInsertRowid;
}

export function updateMailbox(id: number, i: MailboxInput): void {
  const mb = getMailbox(id);
  if (!mb) throw new Error("Mailbox not found");
  const imapCreds = resolveImapCredentials(i, mb);
  const next = {
    label: i.label ?? mb.label,
    display_name: i.display_name ?? mb.display_name,
    smtp_host: i.smtp_host ?? mb.smtp_host,
    smtp_port: Number(i.smtp_port ?? mb.smtp_port),
    smtp_secure: i.smtp_secure === undefined ? mb.smtp_secure : i.smtp_secure ? 1 : 0,
    imap_host: i.imap_host ?? mb.imap_host,
    imap_port: Number(i.imap_port ?? mb.imap_port),
    username: i.username ?? mb.username,
    password_enc: i.password ? encrypt(i.password) : mb.password_enc,
    imap_username: imapCreds.imap_username,
    imap_password_enc: imapCreds.imap_password_enc,
    signature: i.signature === undefined ? mb.signature : i.signature.trim(),
    save_to_sent: i.save_to_sent === undefined ? mb.save_to_sent : i.save_to_sent ? 1 : 0,
    ...limits(i, mb),
  };
  const imapChanged = next.imap_host !== mb.imap_host || next.imap_port !== mb.imap_port || next.imap_username !== mb.imap_username;
  run(
    `UPDATE mailboxes SET label=?, display_name=?, smtp_host=?, smtp_port=?, smtp_secure=?, imap_host=?, imap_port=?, username=?, password_enc=?, imap_username=?, imap_password_enc=?, signature=?, save_to_sent=?, daily_limit=?, followup_share=?, hard_cap=?${imapChanged ? ", imap_uidvalidity=NULL, imap_last_uid=NULL" : ""} WHERE id=?`,
    next.label, next.display_name, next.smtp_host, next.smtp_port, next.smtp_secure, next.imap_host, next.imap_port, next.username, next.password_enc, next.imap_username, next.imap_password_enc, next.signature, next.save_to_sent, next.daily_limit, next.followup_share, next.hard_cap, id,
  );
}

export function deleteMailbox(id: number): void {
  if (get("SELECT 1 FROM emails WHERE mailbox_id = ? LIMIT 1", id) || get("SELECT 1 FROM replies WHERE mailbox_id = ? LIMIT 1", id))
    throw new Error("This Mailbox has sent mail; it can't be deleted (its history feeds the stats).");
  run("DELETE FROM campaign_mailboxes WHERE mailbox_id = ?", id);
  run("DELETE FROM mailboxes WHERE id = ?", id);
}

/** Test SMTP + IMAP; a pass clears an error state so the Mailbox's emails resume. */
export async function testAndRecover(id: number): Promise<{ smtp: string; imap: string }> {
  const mb = getMailbox(id);
  if (!mb) throw new Error("Mailbox not found");
  const r = await testMailbox(mb);
  if (r.smtp === "ok" && r.imap === "ok") run("UPDATE mailboxes SET status='ok', last_error=NULL WHERE id=?", id);
  else run("UPDATE mailboxes SET status='error', last_error=? WHERE id=?", `SMTP: ${r.smtp} / IMAP: ${r.imap}`, id);
  return r;
}

export function markMailboxError(id: number, message: string): void {
  run("UPDATE mailboxes SET status='error', last_error=? WHERE id=?", message, id);
}
