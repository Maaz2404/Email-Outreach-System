import { all, get, run, type MailboxRow } from "./db.ts";
import { encrypt } from "./crypto.ts";
import { isValidEmail, normalizeEmail } from "./leadIdentity.ts";
import { testMailbox } from "./mail.ts";

export const PRESETS = {
  hostinger: { smtp_host: "smtp.hostinger.com", smtp_port: 465, smtp_secure: 1, imap_host: "imap.hostinger.com", imap_port: 993, save_to_sent: 1 },
  gmail: { smtp_host: "smtp.gmail.com", smtp_port: 465, smtp_secure: 1, imap_host: "imap.gmail.com", imap_port: 993, save_to_sent: 0 },
} as const;

export type PublicMailbox = Omit<MailboxRow, "password_enc"> & { campaign_id: number | null; campaign_name: string | null };

export function listMailboxes(): PublicMailbox[] {
  return all<PublicMailbox & { password_enc?: string }>(
    `SELECT m.*, c.id AS campaign_id, c.name AS campaign_name
     FROM mailboxes m
     LEFT JOIN campaigns c ON c.id = (
       SELECT cm.campaign_id FROM campaign_mailboxes cm JOIN campaigns c2 ON c2.id = cm.campaign_id
       WHERE cm.mailbox_id = m.id AND c2.status != 'archived' LIMIT 1)
     ORDER BY m.id`,
  ).map(({ password_enc: _, ...rest }) => rest);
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
  save_to_sent?: boolean | number;
}

export function createMailbox(i: MailboxInput): number {
  const email = normalizeEmail(i.email ?? "");
  if (!isValidEmail(email)) throw new Error("Invalid email address");
  if (!i.password) throw new Error("Password (app password) is required");
  for (const f of ["smtp_host", "imap_host"] as const) if (!i[f]) throw new Error(`${f} is required`);
  return run(
    `INSERT INTO mailboxes (label, email, display_name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, username, password_enc, save_to_sent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    i.label || email, email, i.display_name || "Maaz Ahmad", i.smtp_host!, Number(i.smtp_port ?? 465), i.smtp_secure === false || i.smtp_secure === 0 ? 0 : 1,
    i.imap_host!, Number(i.imap_port ?? 993), i.username || email, encrypt(i.password), i.save_to_sent ? 1 : 0,
  ).lastInsertRowid;
}

export function updateMailbox(id: number, i: MailboxInput): void {
  const mb = getMailbox(id);
  if (!mb) throw new Error("Mailbox not found");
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
    save_to_sent: i.save_to_sent === undefined ? mb.save_to_sent : i.save_to_sent ? 1 : 0,
  };
  run(
    `UPDATE mailboxes SET label=?, display_name=?, smtp_host=?, smtp_port=?, smtp_secure=?, imap_host=?, imap_port=?, username=?, password_enc=?, save_to_sent=? WHERE id=?`,
    next.label, next.display_name, next.smtp_host, next.smtp_port, next.smtp_secure, next.imap_host, next.imap_port, next.username, next.password_enc, next.save_to_sent, id,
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
