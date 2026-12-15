// SMTP send + IMAP read, identical for every provider (Hostinger, Gmail, ...).
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { decrypt } from "./crypto.ts";
import type { MailboxRow } from "./db.ts";
import { emailDomain } from "./leadIdentity.ts";

function password(mb: MailboxRow): string {
  return decrypt(mb.password_enc);
}

function smtp(mb: MailboxRow) {
  return nodemailer.createTransport({
    host: mb.smtp_host,
    port: mb.smtp_port,
    secure: Boolean(mb.smtp_secure),
    auth: { user: mb.username, pass: password(mb) },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 60_000,
  });
}

export function imapAuth(mb: Pick<MailboxRow, "username" | "password_enc" | "imap_username" | "imap_password_enc">): { user: string; pass: string } {
  return {
    user: mb.imap_username || mb.username,
    pass: decrypt(mb.imap_password_enc || mb.password_enc),
  };
}

function imap(mb: MailboxRow): ImapFlow {
  return new ImapFlow({
    host: mb.imap_host,
    port: mb.imap_port,
    secure: true,
    auth: imapAuth(mb),
    logger: false,
    socketTimeout: 60_000,
  });
}

import type { MailAttachment } from "./attachments.ts";

export interface OutgoingMessage {
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments?: MailAttachment[];
  signature?: string;
}

const MD_LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Append optional mailbox signature and render Markdown links `[label](https://...)`.
 * Pure plain-text emails stay 100% plain text (no HTML part). Only when at least one embedded
 * link is present do we produce a minimal multipart HTML alternative (no CSS bloat, no tracking).
 */
export function renderEmailContent(body: string, signature?: string): { text: string; html?: string } {
  const sig = (signature ?? "").trim();
  const combined = sig ? `${body.replace(/\s+$/, "")}\n\n${sig}` : body;
  MD_LINK_RE.lastIndex = 0;
  if (!MD_LINK_RE.test(combined)) {
    return { text: combined };
  }
  const text = combined.replace(MD_LINK_RE, "$1 ($2)");
  const paragraphs = combined
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((para) => {
      const parts: string[] = [];
      let last = 0;
      MD_LINK_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = MD_LINK_RE.exec(para)) !== null) {
        if (m.index > last) parts.push(escapeHtml(para.slice(last, m.index)).replace(/\n/g, "<br>"));
        parts.push(`<a href="${escapeHtml(m[2])}">${escapeHtml(m[1])}</a>`);
        last = m.index + m[0].length;
      }
      if (last < para.length) parts.push(escapeHtml(para.slice(last)).replace(/\n/g, "<br>"));
      return `<p style="margin:0 0 12px 0">${parts.join("")}</p>`;
    })
    .join("");
  const html = `<!doctype html><html><body>${paragraphs}</body></html>`;
  return { text, html };
}

/** Build the raw RFC 5322 message so we control (and keep) its Message-ID. */
export async function buildRaw(mb: MailboxRow, m: OutgoingMessage): Promise<{ raw: Buffer; messageId: string }> {
  const messageId = `<${randomUUID()}@${emailDomain(mb.email) || "localhost"}>`;
  const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  const { text, html } = renderEmailContent(m.text, m.signature !== undefined ? m.signature : mb.signature);
  const info = await builder.sendMail({
    from: { name: mb.display_name, address: mb.email },
    to: m.to,
    subject: m.subject,
    text,
    html,
    messageId,
    inReplyTo: m.inReplyTo ?? undefined,
    references: m.references?.length ? m.references : undefined,
    attachments: m.attachments?.length ? m.attachments : undefined,
  });
  return { raw: info.message as Buffer, messageId };
}

export async function sendRaw(mb: MailboxRow, to: string, raw: Buffer): Promise<void> {
  const t = smtp(mb);
  try {
    await t.sendMail({ envelope: { from: mb.email, to: [to] }, raw });
  } finally {
    t.close();
  }
}

/** Providers that don't file SMTP sends into Sent (Hostinger) get a copy appended over IMAP. */
export async function appendToSent(mb: MailboxRow, raw: Buffer): Promise<void> {
  const c = imap(mb);
  await c.connect();
  try {
    const folders = await c.list();
    const sent = folders.find((f) => f.specialUse === "\\Sent") ?? folders.find((f) => /^(inbox\.)?sent( items| messages)?$/i.test(f.path));
    if (sent) await c.append(sent.path, raw, ["\\Seen"]);
  } finally {
    await c.logout().catch(() => {});
  }
}

export type SendFailure = "transient" | "bounce" | "auth" | "permanent";

export function classifySendError(e: unknown): SendFailure {
  const err = e as { code?: string; responseCode?: number; command?: string };
  if (err.code === "EAUTH" || err.responseCode === 535 || err.responseCode === 534 || err.responseCode === 530) return "auth";
  if (typeof err.responseCode === "number") {
    if (err.responseCode >= 400 && err.responseCode < 500) return "transient";
    if (err.responseCode >= 500) return /RCPT/i.test(err.command ?? "") || [550, 551, 553].includes(err.responseCode) ? "bounce" : "permanent";
  }
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNRESET", "ECONNREFUSED", "EPIPE"].includes(err.code ?? "")) return "transient";
  return "transient";
}

export async function testMailbox(mb: MailboxRow): Promise<{ smtp: string; imap: string }> {
  const out = { smtp: "ok", imap: "ok" };
  const t = smtp(mb);
  try {
    await t.verify();
  } catch (e) {
    out.smtp = (e as Error).message;
  } finally {
    t.close();
  }
  const c = imap(mb);
  try {
    await c.connect();
    await c.logout();
  } catch (e) {
    out.imap = (e as Error).message;
  }
  return out;
}

export interface FetchedMessage {
  uid: number;
  parsed: ParsedMail;
}

/**
 * New INBOX messages since the last seen UID. The first poll (or a UIDVALIDITY change)
 * looks back 14 days so replies to emails sent before the app existed are picked up.
 */
export async function fetchNewInbox(mb: MailboxRow): Promise<{ messages: FetchedMessage[]; uidValidity: string; lastUid: number | null }> {
  const c = imap(mb);
  await c.connect();
  try {
    const lock = await c.getMailboxLock("INBOX");
    try {
      const box = c.mailbox;
      if (!box) throw new Error("INBOX not open");
      const uidValidity = String(box.uidValidity);
      const fresh = mb.imap_uidvalidity !== uidValidity || mb.imap_last_uid === null;
      let uids: number[];
      if (fresh) {
        const found = await c.search({ since: new Date(Date.now() - 14 * 86_400_000) }, { uid: true });
        uids = Array.isArray(found) ? found : [];
      } else {
        const found = await c.search({ uid: `${(mb.imap_last_uid ?? 0) + 1}:*` }, { uid: true });
        uids = (Array.isArray(found) ? found : []).filter((u) => u > (mb.imap_last_uid ?? 0));
      }
      uids = uids.sort((a, b) => a - b).slice(0, 200);
      const messages: FetchedMessage[] = [];
      if (uids.length) {
        for await (const msg of c.fetch(uids.join(","), { uid: true, source: true }, { uid: true })) {
          if (msg.source) messages.push({ uid: msg.uid, parsed: await simpleParser(msg.source) });
        }
      }
      const lastUid = uids.length ? uids[uids.length - 1] : fresh ? Math.max(0, Number(box.uidNext) - 1) : mb.imap_last_uid;
      return { messages, uidValidity, lastUid };
    } finally {
      lock.release();
    }
  } finally {
    await c.logout().catch(() => {});
  }
}
