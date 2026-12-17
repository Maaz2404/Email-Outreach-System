// Inbound mail → Replies, bounces and same-domain flags, with their effects.
import type { ParsedMail } from "mailparser";
import { all, get, run, PENDING_STATUSES, type EmailRow, type MailboxRow, type ReplyRow } from "./db.ts";
import { fetchNewInbox } from "./mail.ts";
import { bouncedRecipients, isAutoReply, isBounce, threadMessageIds, type InboundView } from "./inboundDetect.ts";
import { FREE_MAIL_DOMAINS, emailDomain, normalizeEmail } from "./leadIdentity.ts";
import { addSuppression } from "./suppression.ts";
import { queueLeadUpdate } from "./sheetSync.ts";
import { COL } from "./sheetSchema.ts";
import { emailedLeadsIndex, sheetsConfigured, type EmailedLead } from "./sheets.ts";
import { buildClassifyMessages, extractJson, REPLY_CATEGORIES, type ReplyCategory } from "./prompts.ts";
import { chat } from "./llm.ts";
import { markMailboxError } from "./mailboxes.ts";

function view(p: ParsedMail): InboundView {
  const headers = new Map<string, string>();
  for (const [k, v] of p.headers) {
    if (typeof v === "string") headers.set(k.toLowerCase(), v);
    else if (v && typeof v === "object" && "value" in v) {
      const o = v as { value: unknown; params?: Record<string, string> };
      const params = Object.entries(o.params ?? {}).map(([a, b]) => `${a}=${b}`).join("; ");
      headers.set(k.toLowerCase(), `${String(o.value)}${params ? "; " + params : ""}`);
    }
  }
  return {
    from: normalizeEmail(p.from?.value[0]?.address ?? ""),
    subject: p.subject ?? "",
    text: p.text ?? "",
    headers,
    inReplyTo: p.inReplyTo ?? null,
    references: p.references ?? null,
  };
}

interface LeadRef {
  emailId: number | null;
  tab: string | null;
  key: string | null;
  row: number | null;
  org: string | null;
  original: string;
}

function fromEmail(e: EmailRow): LeadRef {
  return { emailId: e.id, tab: e.lead_tab, key: e.lead_key, row: e.lead_row, org: e.lead_org, original: e.body };
}

function fromSheet(l: EmailedLead): LeadRef {
  return { emailId: null, tab: l.tab, key: l.key, row: l.row, org: l.org, original: "" };
}

function latestSentTo(addr: string): EmailRow | undefined {
  return get<EmailRow>("SELECT * FROM emails WHERE to_addr = ? AND status IN ('sent','bounced') ORDER BY sent_at DESC LIMIT 1", addr);
}

/**
 * The sent email this message is a reply to, by thread headers. A person often replies
 * from another address at a different domain (dr.richard@seekershealth.com replying to
 * richard@seekerscentre.com), which the address match would miss entirely.
 */
function threadSent(v: InboundView): EmailRow | undefined {
  const ids = threadMessageIds(v);
  if (!ids.length) return undefined;
  return get<EmailRow>(
    `SELECT * FROM emails WHERE message_id IN (${ids.map(() => "?").join(",")}) AND status IN ('sent','bounced') ORDER BY sent_at DESC LIMIT 1`,
    ...ids,
  );
}

async function sheetIndex(): Promise<Map<string, EmailedLead>> {
  if (!sheetsConfigured()) return new Map();
  try {
    return await emailedLeadsIndex();
  } catch (e) {
    console.warn("emailed index unavailable:", (e as Error).message);
    return new Map();
  }
}

function insertReply(mailboxId: number, kind: ReplyRow["kind"], v: InboundView, messageId: string, receivedAt: string, ref: LeadRef, category: string | null, source: string | null): number | null {
  const r = run(
    `INSERT OR IGNORE INTO replies (mailbox_id, email_id, lead_tab, lead_key, lead_row, lead_org, kind, from_addr, subject, body_text, message_id, received_at, category, category_source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    mailboxId, ref.emailId, ref.tab, ref.key, ref.row, ref.org, kind, v.from, v.subject.slice(0, 500), v.text.slice(0, 20_000), messageId, receivedAt, category, source,
  );
  return r.changes ? r.lastInsertRowid : null;
}

/** Attribute an inbound reply to the mailbox that originally sent the email, not whichever mailbox polled a shared IMAP inbox. */
function resolveTargetMailboxId(polledMb: MailboxRow, sent: EmailRow | undefined, p: ParsedMail): number {
  if (sent?.mailbox_id) return sent.mailbox_id;
  // For pre-app emails (no sent row in DB), match recipient/Delivered-To header against our mailboxes.
  const toList = Array.isArray(p.to) ? p.to : p.to ? [p.to] : [];
  const addrs = new Set<string>(
    toList.flatMap((t) => t.value.map((a) => normalizeEmail(a.address ?? ""))).filter(Boolean),
  );
  const deliveredTo = p.headers.get("delivered-to");
  if (typeof deliveredTo === "string") addrs.add(normalizeEmail(deliveredTo));
  if (addrs.size > 0) {
    for (const m of all<{ id: number; email: string }>("SELECT id, email FROM mailboxes")) {
      if (addrs.has(normalizeEmail(m.email))) return m.id;
    }
  }
  return polledMb.id;
}

function alreadyRecorded(mailboxId: number, messageId: string, hasRealMessageId: boolean): boolean {
  if (hasRealMessageId) return Boolean(get("SELECT 1 FROM replies WHERE message_id = ? LIMIT 1", messageId));
  return Boolean(get("SELECT 1 FROM replies WHERE mailbox_id = ? AND message_id = ? LIMIT 1", mailboxId, messageId));
}

async function classify(original: string, reply: string): Promise<ReplyCategory | null> {
  try {
    const out = extractJson<{ category?: string }>(await chat(buildClassifyMessages(original, reply), { temperature: 0, maxTokens: 50 }));
    const c = out?.category as ReplyCategory | undefined;
    return c && REPLY_CATEGORIES.includes(c) ? c : null;
  } catch (e) {
    console.warn("reply classification failed:", (e as Error).message);
    return null;
  }
}

/** Effects of a Reply category (additive; see docs/scope.md). */
export function applyEffects(r: Pick<ReplyRow, "lead_tab" | "lead_key" | "lead_row" | "from_addr" | "kind">, category: string | null): void {
  if (category === "bounce") {
    addSuppression(r.from_addr, "bounce");
    return;
  }
  if (category === "out_of_office" || r.kind !== "reply") return;
  if (r.lead_tab && r.lead_key) {
    queueLeadUpdate(r.lead_tab, r.lead_key, r.lead_row, { [COL.emailReply]: true });
    run(
      `UPDATE emails SET status = 'cancelled', last_error = 'lead replied' WHERE lead_tab = ? AND lead_key = ? AND kind = 'followup' AND status IN (${PENDING_STATUSES.map(() => "?").join(",")})`,
      r.lead_tab, r.lead_key, ...PENDING_STATUSES,
    );
  }
  if (category === "not_interested") addSuppression(r.from_addr, "not interested");
}

export async function processInbound(mb: MailboxRow, p: ParsedMail, uid: number, ownAddresses: Set<string>): Promise<void> {
  const v = view(p);
  if (!v.from || ownAddresses.has(v.from)) return;
  const hasRealMessageId = Boolean(p.messageId);
  const messageId = p.messageId || `uid-${mb.id}-${uid}`;
  const receivedAt = (p.date ?? new Date()).toISOString();

  if (isBounce(v)) {
    const index = await sheetIndex();
    const candidates = new Set<string>([
      ...all<{ to_addr: string }>("SELECT DISTINCT to_addr FROM emails WHERE status IN ('sent','bounced')").map((r) => r.to_addr),
      ...index.keys(),
    ]);
    for (const addr of bouncedRecipients(v.text, candidates)) {
      const sent = latestSentTo(addr);
      const ref = sent ? fromEmail(sent) : index.get(addr) ? fromSheet(index.get(addr)!) : null;
      if (!ref) continue;
      const targetMb = resolveTargetMailboxId(mb, sent, p);
      const bounceMsgId = `${messageId}#${addr}`;
      if (alreadyRecorded(targetMb, bounceMsgId, hasRealMessageId)) continue;
      if (sent) run("UPDATE emails SET status = 'bounced', last_error = 'bounced' WHERE id = ? AND status = 'sent'", sent.id);
      const bounceView = { ...v, from: addr };
      if (insertReply(targetMb, "bounce", bounceView, bounceMsgId, receivedAt, ref, "bounce", "header") !== null)
        applyEffects({ lead_tab: ref.tab, lead_key: ref.key, lead_row: ref.row, from_addr: addr, kind: "bounce" }, "bounce");
    }
    return;
  }

  const sent = threadSent(v) ?? latestSentTo(v.from);
  let ref: LeadRef | null = sent ? fromEmail(sent) : null;
  if (!ref) {
    const hit = (await sheetIndex()).get(v.from);
    if (hit) ref = fromSheet(hit);
  }

  if (ref) {
    const targetMb = resolveTargetMailboxId(mb, sent, p);
    if (alreadyRecorded(targetMb, messageId, hasRealMessageId)) return;
    const auto = isAutoReply(v);
    const category = auto ? "out_of_office" : await classify(ref.original, v.text);
    const id = insertReply(targetMb, "reply", v, messageId, receivedAt, ref, category, category ? (auto ? "header" : "llm") : null);
    if (id !== null) applyEffects({ lead_tab: ref.tab, lead_key: ref.key, lead_row: ref.row, from_addr: v.from, kind: "reply" }, category);
    return;
  }

  // someone else at a domain we emailed: flag for review, never counted
  const domain = emailDomain(v.from);
  if (!domain || FREE_MAIL_DOMAINS.has(domain)) return;
  const sameDomain = get<EmailRow>("SELECT * FROM emails WHERE to_addr LIKE ? AND status IN ('sent','bounced') ORDER BY sent_at DESC LIMIT 1", `%@${domain}`);
  let flagRef: LeadRef | null = sameDomain ? fromEmail(sameDomain) : null;
  if (!flagRef) {
    for (const [addr, l] of await sheetIndex()) if (emailDomain(addr) === domain) { flagRef = fromSheet(l); break; }
  }
  if (flagRef) {
    const targetMb = resolveTargetMailboxId(mb, sameDomain, p);
    if (alreadyRecorded(targetMb, messageId, hasRealMessageId)) return;
    insertReply(targetMb, "flagged", v, messageId, receivedAt, { ...flagRef, emailId: sameDomain?.id ?? null }, null, null);
  }
}

export async function pollMailbox(mb: MailboxRow): Promise<number> {
  const own = new Set(
    all<{ email: string; imap_username: string | null }>("SELECT email, imap_username FROM mailboxes")
      .flatMap((r) => [r.email, r.imap_username ? normalizeEmail(r.imap_username) : null])
      .filter((x): x is string => Boolean(x)),
  );
  let res;
  try {
    res = await fetchNewInbox(mb);
  } catch (e) {
    const msg = (e as Error).message;
    if (/auth|login|credentials|invalid/i.test(msg)) markMailboxError(mb.id, `IMAP login failed: ${msg}`);
    throw e;
  }
  for (const m of res.messages) {
    try {
      await processInbound(mb, m.parsed, m.uid, own);
    } catch (e) {
      console.error(`[imap] ${mb.email} uid ${m.uid}:`, e);
    }
  }
  run("UPDATE mailboxes SET imap_uidvalidity = ?, imap_last_uid = ?, imap_last_poll = ? WHERE id = ?", res.uidValidity, res.lastUid, new Date().toISOString(), mb.id);
  return res.messages.length;
}

export function setReplyCategory(id: number, category: string | null): void {
  if (category !== null && !REPLY_CATEGORIES.includes(category as ReplyCategory)) throw new Error("Unknown category");
  const r = get<ReplyRow>("SELECT * FROM replies WHERE id = ?", id);
  if (!r) throw new Error("Reply not found");
  // a flagged message that you file under a category becomes a real Reply
  const kind = r.kind === "flagged" && category ? "reply" : r.kind;
  run("UPDATE replies SET category = ?, category_source = 'manual', kind = ?, reviewed = 1 WHERE id = ?", category, kind, id);
  applyEffects({ ...r, kind }, category);
}

export interface ReplyThreadItem {
  id: number;
  kind: "first" | "followup";
  subject: string;
  body: string;
  sent_at: string | null;
}

export function listReplies(filter: "all" | "unreviewed" | "flagged") {
  const where = filter === "flagged" ? "r.kind = 'flagged'" : filter === "unreviewed" ? "r.reviewed = 0" : "1=1";
  const rows = all<ReplyRow & { mailbox_email: string; campaign_name: string | null }>(
    `SELECT r.*, m.email AS mailbox_email, c.name AS campaign_name
     FROM replies r JOIN mailboxes m ON m.id = r.mailbox_id
     LEFT JOIN emails e ON e.id = r.email_id LEFT JOIN campaigns c ON c.id = e.campaign_id
     WHERE ${where} ORDER BY r.received_at DESC LIMIT 300`,
  );
  return rows.map((r) => {
    let sent_emails: ReplyThreadItem[] = [];
    if (r.lead_tab && r.lead_key) {
      sent_emails = all<ReplyThreadItem>(
        `SELECT id, kind, subject, body, sent_at FROM emails
         WHERE lead_tab = ? AND lead_key = ? AND status IN ('sent','bounced')
         ORDER BY COALESCE(sent_at, created_at), id`,
        r.lead_tab, r.lead_key,
      );
    } else if (r.email_id) {
      sent_emails = all<ReplyThreadItem>(
        `SELECT id, kind, subject, body, sent_at FROM emails WHERE id = ?`,
        r.email_id,
      );
    }
    return { ...r, sent_emails };
  });
}
