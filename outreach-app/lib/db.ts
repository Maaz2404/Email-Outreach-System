// SQLite holds sending state only. Lead data lives in the Google Sheet.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mailboxes (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  smtp_host TEXT NOT NULL, smtp_port INTEGER NOT NULL, smtp_secure INTEGER NOT NULL DEFAULT 1,
  imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL DEFAULT 993,
  username TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  imap_username TEXT,
  imap_password_enc TEXT,
  signature TEXT NOT NULL DEFAULT '',
  save_to_sent INTEGER NOT NULL DEFAULT 0,
  daily_limit INTEGER NOT NULL DEFAULT 30,    -- Daily limit (GLOSSARY.md)
  followup_share INTEGER NOT NULL DEFAULT 15, -- Follow-up share of the Daily limit
  status TEXT NOT NULL DEFAULT 'ok',          -- ok | error
  last_error TEXT,
  imap_uidvalidity TEXT, imap_last_uid INTEGER, imap_last_poll TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'four_step',   -- four_step | example | locked_offer
  personalisation TEXT NOT NULL DEFAULT '', who_am_i TEXT NOT NULL DEFAULT '',
  offer TEXT NOT NULL DEFAULT '', cta TEXT NOT NULL DEFAULT '',
  example_email TEXT NOT NULL DEFAULT '',
  subject_guide TEXT NOT NULL DEFAULT '',     -- 4-step subject line (guidance or exact)
  example_subject TEXT NOT NULL DEFAULT '',   -- subject of the Example email
  locked_subject TEXT NOT NULL DEFAULT '',    -- locked_offer subject template (supports {{...}} slots)
  locked_template TEXT NOT NULL DEFAULT '',   -- locked_offer body template (only {{...}} slots filled by LLM)
  model_emails TEXT NOT NULL DEFAULT '[]',    -- JSON string[]
  signature TEXT NOT NULL DEFAULT '',         -- auto-attached campaign signature (supports [label](url))
  rules TEXT NOT NULL DEFAULT '',             -- required rules / must-do instructions for the LLM
  constraints TEXT NOT NULL DEFAULT '',       -- hard constraints / don't-do rules for the LLM
  ab_enabled INTEGER NOT NULL DEFAULT 0,      -- 1 = A/B test enabled (50/50 split)
  variant_b TEXT,                             -- JSON DraftingBrief for Variant B
  status TEXT NOT NULL DEFAULT 'setup',       -- setup | running | paused | archived
  period_start TEXT, period_end TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS campaign_mailboxes (
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  mailbox_id INTEGER NOT NULL REFERENCES mailboxes(id),
  weight INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (campaign_id, mailbox_id)
);
CREATE TABLE IF NOT EXISTS emails (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  mailbox_id INTEGER REFERENCES mailboxes(id),
  kind TEXT NOT NULL DEFAULT 'first',         -- first | followup
  parent_email_id INTEGER REFERENCES emails(id),
  lead_tab TEXT NOT NULL, lead_key TEXT NOT NULL, lead_row INTEGER,
  lead_org TEXT NOT NULL DEFAULT '', lead_name TEXT NOT NULL DEFAULT '',
  lead_location TEXT NOT NULL DEFAULT '',
  variant TEXT NOT NULL DEFAULT 'A',          -- A | B
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',       -- draft | confirmed | scheduled | sending | sent | failed | bounced | cancelled
  scheduled_at TEXT, sent_at TEXT,
  message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  prepared INTEGER NOT NULL DEFAULT 0,        -- 1 = Follow-up prepared by the Follow-up module
  deferrals INTEGER NOT NULL DEFAULT 0,       -- times pushed to the next day by the Daily limit
  frozen_until TEXT,                          -- YYYY-MM-DD (PKT) until which this follow-up draft is frozen
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS emails_status ON emails(status, scheduled_at);
CREATE INDEX IF NOT EXISTS emails_to ON emails(to_addr);
CREATE TABLE IF NOT EXISTS replies (
  id INTEGER PRIMARY KEY,
  mailbox_id INTEGER NOT NULL REFERENCES mailboxes(id),
  email_id INTEGER REFERENCES emails(id),
  lead_tab TEXT, lead_key TEXT, lead_row INTEGER, lead_org TEXT,
  kind TEXT NOT NULL,                         -- reply | bounce | flagged
  from_addr TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL,
  received_at TEXT NOT NULL,
  category TEXT,                              -- see REPLY_CATEGORIES; NULL = unclassified
  category_source TEXT,                       -- llm | header | manual
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (mailbox_id, message_id)
);
CREATE TABLE IF NOT EXISTS suppression (
  id INTEGER PRIMARY KEY,
  value TEXT NOT NULL UNIQUE,                 -- address or domain, lower-case
  type TEXT NOT NULL,                         -- address | domain
  reason TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS followup_marks (     -- per first email: Line-up order, removal and freeze
  email_id INTEGER PRIMARY KEY REFERENCES emails(id) ON DELETE CASCADE,
  rank REAL,                                  -- manual Line-up position; NULL = ordered by Fit
  removed INTEGER NOT NULL DEFAULT 0,         -- 1 = Removed from follow-up
  frozen_until TEXT                           -- YYYY-MM-DD (PKT) until which this line-up entry is frozen
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sheet_writes (
  id INTEGER PRIMARY KEY,
  lead_tab TEXT NOT NULL, lead_key TEXT NOT NULL, lead_row INTEGER,
  updates TEXT NOT NULL,                      -- JSON {column: value}
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS campaign_attachments (
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  attachment_id INTEGER NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
  include_in_followups INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, attachment_id)
);
CREATE TABLE IF NOT EXISTS icp_presets (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT '',
  locations TEXT NOT NULL DEFAULT '',
  headcount_min INTEGER NOT NULL DEFAULT 5,
  headcount_max INTEGER NOT NULL DEFAULT 25,
  est_revenue TEXT NOT NULL DEFAULT '',
  titles TEXT NOT NULL DEFAULT '',
  exclusions TEXT NOT NULL DEFAULT '',
  offer TEXT NOT NULL DEFAULT '',
  hot_signals TEXT NOT NULL DEFAULT '',
  target_tab TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS finder_runs (
  id INTEGER PRIMARY KEY,
  preset_id INTEGER REFERENCES icp_presets(id) ON DELETE SET NULL,
  preset_name TEXT NOT NULL,
  target_tab TEXT NOT NULL,
  batch_size INTEGER NOT NULL DEFAULT 15,
  budget_mode TEXT NOT NULL DEFAULT 'free',
  extra_notes TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  summary TEXT NOT NULL DEFAULT '',
  hot_count INTEGER NOT NULL DEFAULT 0,
  warm_count INTEGER NOT NULL DEFAULT 0,
  spend_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
`;

const g = globalThis as unknown as { __outreachDb?: DatabaseSync };

export function dataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), "data"));
}

export function db(): DatabaseSync {
  if (g.__outreachDb) return g.__outreachDb;
  fs.mkdirSync(dataDir(), { recursive: true });
  const d = new DatabaseSync(path.join(dataDir(), "outreach.db"));
  d.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  d.exec(SCHEMA);
  migrate(d);
  g.__outreachDb = d;
  return d;
}

/** Bring databases created by older versions up to SCHEMA (CREATE TABLE IF NOT EXISTS skips them). */
function migrate(d: DatabaseSync): void {
  const cols = (t: string) => new Set((d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  const add = (t: string, col: string, def: string) => { if (!cols(t).has(col)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`); };
  add("mailboxes", "daily_limit", "INTEGER NOT NULL DEFAULT 30");
  add("mailboxes", "followup_share", "INTEGER NOT NULL DEFAULT 15");
  add("mailboxes", "hard_cap", "INTEGER"); // NULL = no cap: the Daily limit only warns
  add("mailboxes", "imap_username", "TEXT");
  add("mailboxes", "imap_password_enc", "TEXT");
  add("mailboxes", "signature", "TEXT NOT NULL DEFAULT ''");
  add("emails", "prepared", "INTEGER NOT NULL DEFAULT 0");
  add("emails", "deferrals", "INTEGER NOT NULL DEFAULT 0");
  add("emails", "lead_location", "TEXT NOT NULL DEFAULT ''");
  add("emails", "variant", "TEXT NOT NULL DEFAULT 'A'");
  add("emails", "frozen_until", "TEXT");
  add("followup_marks", "frozen_until", "TEXT");
  add("campaigns", "subject_guide", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "example_subject", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "locked_subject", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "locked_template", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "signature", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "rules", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "constraints", "TEXT NOT NULL DEFAULT ''");
  add("campaigns", "ab_enabled", "INTEGER NOT NULL DEFAULT 0");
  add("campaigns", "variant_b", "TEXT");
  add("campaign_mailboxes", "weight", "INTEGER NOT NULL DEFAULT 1");
  // ADR 0003: per-Campaign follow-up settings were replaced by the Follow-up module.
  for (const col of ["followup_brief", "followup_wait_days", "followup_max", "auto_followups"])
    if (cols("campaigns").has(col)) d.exec(`ALTER TABLE campaigns DROP COLUMN ${col}`);
  // Deduplicate replies that share a message_id (when two mailboxes poll the same IMAP inbox),
  // keeping the copy attributed to the mailbox that originally sent the email.
  d.exec(`
    DELETE FROM replies WHERE id NOT IN (
      SELECT id FROM (
        SELECT r.id,
               ROW_NUMBER() OVER (
                 PARTITION BY r.message_id
                 ORDER BY (CASE WHEN e.mailbox_id IS NOT NULL AND r.mailbox_id = e.mailbox_id THEN 0 ELSE 1 END),
                          r.reviewed DESC,
                          r.id ASC
               ) AS rn
        FROM replies r
        LEFT JOIN emails e ON e.id = r.email_id
      ) WHERE rn = 1
    );
    UPDATE replies
    SET mailbox_id = (SELECT e.mailbox_id FROM emails e WHERE e.id = replies.email_id)
    WHERE email_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM emails e WHERE e.id = replies.email_id AND e.mailbox_id IS NOT NULL AND e.mailbox_id != replies.mailbox_id)
      AND NOT EXISTS (SELECT 1 FROM replies r2 WHERE r2.message_id = replies.message_id AND r2.mailbox_id = (SELECT e.mailbox_id FROM emails e WHERE e.id = replies.email_id));
  `);
}

type Param = string | number | bigint | null | Uint8Array;

export function all<T>(sql: string, ...params: Param[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}

export function get<T>(sql: string, ...params: Param[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number } {
  const r = db().prepare(sql).run(...params);
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
}

export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export const nowIso = () => new Date().toISOString();

// ---- row types ----
export interface MailboxRow {
  id: number; label: string; email: string; display_name: string;
  smtp_host: string; smtp_port: number; smtp_secure: number;
  imap_host: string; imap_port: number; username: string; password_enc: string;
  imap_username: string | null; imap_password_enc: string | null;
  signature: string;
  save_to_sent: number; daily_limit: number; followup_share: number; hard_cap: number | null; status: string; last_error: string | null;
  imap_uidvalidity: string | null; imap_last_uid: number | null; imap_last_poll: string | null;
  created_at: string;
}
export interface CampaignRow {
  id: number; name: string; method: "four_step" | "example" | "locked_offer";
  personalisation: string; who_am_i: string; offer: string; cta: string;
  example_email: string; model_emails: string;
  subject_guide: string; example_subject: string;
  locked_subject: string; locked_template: string;
  signature: string; rules: string; constraints: string;
  ab_enabled: number; variant_b: string | null;
  status: "setup" | "running" | "paused" | "archived";
  period_start: string | null; period_end: string | null; created_at: string;
}
export interface EmailRow {
  id: number; campaign_id: number; mailbox_id: number | null; kind: "first" | "followup";
  parent_email_id: number | null; lead_tab: string; lead_key: string; lead_row: number | null;
  lead_org: string; lead_name: string; lead_location: string; variant: "A" | "B"; to_addr: string; subject: string; body: string;
  status: string; scheduled_at: string | null; sent_at: string | null; message_id: string | null;
  attempts: number; last_error: string | null; prepared: number; deferrals: number; frozen_until: string | null; created_at: string;
}
export interface ReplyRow {
  id: number; mailbox_id: number; email_id: number | null; lead_tab: string | null; lead_key: string | null;
  lead_row: number | null; lead_org: string | null; kind: "reply" | "bounce" | "flagged";
  from_addr: string; subject: string; body_text: string; message_id: string; received_at: string;
  category: string | null; category_source: string | null; reviewed: number; created_at: string;
}

export interface AttachmentRow {
  id: number; name: string; filename: string; mime_type: string;
  size_bytes: number; storage_path: string; created_at: string;
}
export interface IcpPresetRow {
  id: number; slug: string; name: string; industry: string; locations: string;
  headcount_min: number; headcount_max: number; est_revenue: string;
  titles: string; exclusions: string; offer: string; hot_signals: string;
  target_tab: string; created_at: string;
}
export interface FinderRunRow {
  id: number; preset_id: number | null; preset_name: string; target_tab: string;
  batch_size: number; budget_mode: "free" | "subpenny"; extra_notes: string;
  prompt: string; status: "queued" | "running" | "done" | "cancelled";
  summary: string; hot_count: number; warm_count: number; spend_usd: number;
  created_at: string; completed_at: string | null;
}

/** Statuses that mean "this Lead is already in a Campaign". */
export const LIVE_EMAIL_STATUSES = ["draft", "confirmed", "scheduled", "sending", "sent", "bounced"];
export const PENDING_STATUSES = ["draft", "confirmed", "scheduled"];
