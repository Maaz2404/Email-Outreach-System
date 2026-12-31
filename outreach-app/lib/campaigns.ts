// Campaigns: Drafting brief, Mailboxes, Drafts → confirmed → scheduled.
import { all, get, run, tx, nowIso, LIVE_EMAIL_STATUSES, type CampaignRow, type EmailRow } from "./db.ts";
import { COL, isChecked } from "./sheetSchema.ts";
import { findLead, readLeadList } from "./sheets.ts";
import { isValidEmail, normalizeEmail } from "./leadIdentity.ts";
import { isSuppressed } from "./suppression.ts";
import { assignEqually, dailyVolumeWarnings, randomTimes } from "./schedule.ts";
import {
  assembleLockedOffer, buildDraftMessages, buildLockedOfferMessages, extractJson, planLockedOffer,
  type DraftingBrief, type Method,
} from "./prompts.ts";
import { chat } from "./llm.ts";
import { copyCampaignAttachments, listCampaignAttachments } from "./attachments.ts";
import { businessWindows, DEFAULT_FALLBACK_TZ, randomTimesInWindows, resolveTimezone } from "./timezone.ts";
import { campaignAbStats } from "./stats.ts";

export function senderFirstName(): string {
  return process.env.SENDER_FIRST_NAME || "Maaz";
}

export function getCampaign(id: number): CampaignRow {
  const c = get<CampaignRow>("SELECT * FROM campaigns WHERE id = ?", id);
  if (!c) throw new Error("Campaign not found");
  return c;
}

const VALID_METHODS: Method[] = ["four_step", "example", "locked_offer"];
function normalizeMethod(v: unknown, fallback: Method): Method {
  return VALID_METHODS.includes(v as Method) ? (v as Method) : fallback;
}

export function parseVariantB(c: CampaignRow): DraftingBrief {
  const base: DraftingBrief = {
    method: c.method,
    personalisation: c.personalisation,
    who_am_i: c.who_am_i,
    offer: c.offer,
    cta: c.cta,
    example_email: c.example_email,
    subject_guide: c.subject_guide,
    example_subject: c.example_subject,
    locked_subject: c.locked_subject ?? "",
    locked_template: c.locked_template ?? "",
    model_emails: JSON.parse(c.model_emails || "[]"),
    signature: c.signature ?? "",
    rules: c.rules ?? "",
    constraints: c.constraints ?? "",
  };
  if (!c.variant_b) return base;
  try {
    const raw = JSON.parse(c.variant_b) as Partial<DraftingBrief>;
    return {
      method: normalizeMethod(raw.method, base.method),
      personalisation: typeof raw.personalisation === "string" ? raw.personalisation : base.personalisation,
      who_am_i: typeof raw.who_am_i === "string" ? raw.who_am_i : base.who_am_i,
      offer: typeof raw.offer === "string" ? raw.offer : base.offer,
      cta: typeof raw.cta === "string" ? raw.cta : base.cta,
      example_email: typeof raw.example_email === "string" ? raw.example_email : base.example_email,
      subject_guide: typeof raw.subject_guide === "string" ? raw.subject_guide : base.subject_guide,
      example_subject: typeof raw.example_subject === "string" ? raw.example_subject : base.example_subject,
      locked_subject: typeof raw.locked_subject === "string" ? raw.locked_subject : base.locked_subject,
      locked_template: typeof raw.locked_template === "string" ? raw.locked_template : base.locked_template,
      model_emails: Array.isArray(raw.model_emails) ? raw.model_emails.map(String).filter((s) => s.trim()) : base.model_emails,
      signature: typeof raw.signature === "string" ? raw.signature : base.signature,
      rules: typeof raw.rules === "string" ? raw.rules : base.rules,
      constraints: typeof raw.constraints === "string" ? raw.constraints : base.constraints,
    };
  } catch {
    return base;
  }
}

export function briefOf(c: CampaignRow, variant: "A" | "B" = "A"): DraftingBrief {
  if (variant === "B" && c.ab_enabled) return parseVariantB(c);
  return {
    method: c.method,
    personalisation: c.personalisation,
    who_am_i: c.who_am_i,
    offer: c.offer,
    cta: c.cta,
    example_email: c.example_email,
    subject_guide: c.subject_guide,
    example_subject: c.example_subject,
    locked_subject: c.locked_subject ?? "",
    locked_template: c.locked_template ?? "",
    model_emails: JSON.parse(c.model_emails || "[]"),
    signature: c.signature ?? "",
    rules: c.rules ?? "",
    constraints: c.constraints ?? "",
  };
}

export function campaignSignature(campaignId: number, variant: "A" | "B" = "A"): string {
  const c = get<CampaignRow>("SELECT * FROM campaigns WHERE id = ?", campaignId);
  if (!c) return "";
  const vSig = (briefOf(c, variant).signature ?? "").trim();
  return vSig || (c.signature ?? "").trim();
}

export function listCampaigns() {
  return all<CampaignRow & { drafts: number; queued: number; sent: number; replied: number; mailboxes: string | null }>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM emails e WHERE e.campaign_id = c.id AND e.status IN ('draft','generating')) AS drafts,
       (SELECT COUNT(*) FROM emails e WHERE e.campaign_id = c.id AND e.status IN ('confirmed','scheduled','sending')) AS queued,
       (SELECT COUNT(*) FROM emails e WHERE e.campaign_id = c.id AND e.status IN ('sent','bounced')) AS sent,
       (SELECT COUNT(DISTINCT e.lead_tab || '|' || e.lead_key) FROM emails e WHERE e.campaign_id = c.id
          AND EXISTS (SELECT 1 FROM replies r WHERE r.lead_key = e.lead_key AND r.lead_tab = e.lead_tab AND r.kind = 'reply')) AS replied,
       (SELECT GROUP_CONCAT(m.email, ', ') FROM campaign_mailboxes cm JOIN mailboxes m ON m.id = cm.mailbox_id WHERE cm.campaign_id = c.id) AS mailboxes
     FROM campaigns c ORDER BY c.status = 'archived', c.id DESC`,
  );
}

export function createCampaign(name: string, copyFrom?: number): number {
  if (!name.trim()) throw new Error("Name is required");
  if (copyFrom === undefined) return run("INSERT INTO campaigns (name) VALUES (?)", name.trim()).lastInsertRowid;
  // Copies the Drafting brief only: Mailboxes, period, status and emails stay with the original.
  const src = getCampaign(copyFrom);
  const newId = run(
    `INSERT INTO campaigns (name, method, personalisation, who_am_i, offer, cta, example_email, subject_guide, example_subject, locked_subject, locked_template, model_emails, signature, rules, constraints, ab_enabled, variant_b)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    name.trim(), src.method, src.personalisation, src.who_am_i, src.offer, src.cta, src.example_email, src.subject_guide, src.example_subject, src.locked_subject ?? "", src.locked_template ?? "", src.model_emails, src.signature ?? "", src.rules ?? "", src.constraints ?? "", src.ab_enabled, src.variant_b,
  ).lastInsertRowid;
  copyCampaignAttachments(copyFrom, newId);
  return newId;
}

const EDITABLE = [
  "name", "method", "personalisation", "who_am_i", "offer", "cta", "example_email",
  "subject_guide", "example_subject", "locked_subject", "locked_template", "signature", "rules", "constraints",
] as const;

export function updateCampaign(id: number, patch: Record<string, unknown>): void {
  const c = getCampaign(id);
  for (const k of EDITABLE) {
    if (patch[k] === undefined) continue;
    if (k === "method" && !VALID_METHODS.includes(String(patch[k]) as Method)) throw new Error("Invalid method");
    run(`UPDATE campaigns SET ${k} = ? WHERE id = ?`, String(patch[k]), id);
  }
  if (patch.model_emails !== undefined) {
    const list = (patch.model_emails as unknown[]).map(String).filter((s) => s.trim());
    run("UPDATE campaigns SET model_emails = ? WHERE id = ?", JSON.stringify(list), id);
  }
  if (patch.ab_enabled !== undefined) {
    const on = patch.ab_enabled ? 1 : 0;
    run("UPDATE campaigns SET ab_enabled = ? WHERE id = ?", on, id);
    if (on && !c.variant_b && patch.variant_b === undefined) {
      run("UPDATE campaigns SET variant_b = ? WHERE id = ?", JSON.stringify(briefOf(getCampaign(id), "A")), id);
    }
  }
  if (patch.variant_b !== undefined) {
    if (patch.variant_b === null) {
      run("UPDATE campaigns SET variant_b = NULL WHERE id = ?", id);
    } else if (typeof patch.variant_b === "object") {
      const vb = patch.variant_b as Partial<DraftingBrief>;
      const clean: DraftingBrief = {
        method: normalizeMethod(vb.method, "four_step"),
        personalisation: String(vb.personalisation ?? ""),
        who_am_i: String(vb.who_am_i ?? ""),
        offer: String(vb.offer ?? ""),
        cta: String(vb.cta ?? ""),
        example_email: String(vb.example_email ?? ""),
        subject_guide: String(vb.subject_guide ?? ""),
        example_subject: String(vb.example_subject ?? ""),
        locked_subject: String(vb.locked_subject ?? ""),
        locked_template: String(vb.locked_template ?? ""),
        model_emails: Array.isArray(vb.model_emails) ? vb.model_emails.map(String).filter((s) => s.trim()) : [],
        signature: String(vb.signature ?? ""),
        rules: String(vb.rules ?? ""),
        constraints: String(vb.constraints ?? ""),
      };
      run("UPDATE campaigns SET variant_b = ? WHERE id = ?", JSON.stringify(clean), id);
    }
  }
}

export function campaignMailboxIds(id: number): number[] {
  return all<{ mailbox_id: number }>("SELECT mailbox_id FROM campaign_mailboxes WHERE campaign_id = ? ORDER BY mailbox_id", id).map((r) => r.mailbox_id);
}

export function campaignMailboxWeights(id: number): Map<number, number> {
  return new Map(
    all<{ mailbox_id: number; weight: number }>("SELECT mailbox_id, weight FROM campaign_mailboxes WHERE campaign_id = ? ORDER BY mailbox_id", id)
      .map((r) => [r.mailbox_id, r.weight]),
  );
}

/** A Mailbox can serve any number of Campaigns; its Daily limit is shared across all of them. */
export function setCampaignMailboxes(id: number, mailboxIds: number[], weights?: Record<number, number> | Map<number, number>): void {
  const c = getCampaign(id);
  if (c.status === "archived") throw new Error("Campaign is archived");
  const uniqueIds = [...new Set(mailboxIds)];
  const existingWeights = campaignMailboxWeights(id);
  const weightOf = (m: number): number => {
    const raw = weights instanceof Map ? weights.get(m) : weights?.[m];
    if (raw === undefined) return existingWeights.get(m) ?? 1;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) throw new Error("Split weights must be positive whole numbers");
    return n;
  };
  const resolved = uniqueIds.map((m) => [m, weightOf(m)] as const);
  tx(() => {
    const removed = campaignMailboxIds(id).filter((m) => !uniqueIds.includes(m));
    run("DELETE FROM campaign_mailboxes WHERE campaign_id = ?", id);
    for (const [m, w] of resolved) run("INSERT INTO campaign_mailboxes (campaign_id, mailbox_id, weight) VALUES (?, ?, ?)", id, m, w);
    // first emails on a removed Mailbox move to the remaining ones (follow-ups can't change Mailbox)
    for (const m of removed) moveFirstEmails(id, m, uniqueIds);
    // rebalance confirmed (not yet scheduled) first emails to match the updated split
    if (uniqueIds.length > 0) rebalanceConfirmed(id);
  });
}

function rebalanceConfirmed(campaignId: number): void {
  const mailboxes = campaignMailboxIds(campaignId);
  if (mailboxes.length === 0) return;
  const confirmed = all<{ id: number }>(
    "SELECT id FROM emails WHERE campaign_id = ? AND kind = 'first' AND status = 'confirmed' ORDER BY id",
    campaignId,
  ).map((r) => r.id);
  if (confirmed.length === 0) return;
  const rows = all<{ mailbox_id: number; n: number }>(
    "SELECT mailbox_id, COUNT(*) AS n FROM emails WHERE campaign_id = ? AND kind = 'first' AND mailbox_id IS NOT NULL AND status IN ('scheduled','sending') GROUP BY mailbox_id",
    campaignId,
  );
  const existing = new Map(mailboxes.map((id) => [id, 0]));
  for (const r of rows) if (existing.has(r.mailbox_id)) existing.set(r.mailbox_id, r.n);
  const assign = assignEqually(confirmed, mailboxes, existing, campaignMailboxWeights(campaignId));
  for (const [emailId, mb] of assign) run("UPDATE emails SET mailbox_id = ? WHERE id = ?", mb, emailId);
}

function moveFirstEmails(campaignId: number, fromMailbox: number, targets: number[]): number {
  const pending = all<{ id: number }>(
    "SELECT id FROM emails WHERE campaign_id = ? AND mailbox_id = ? AND kind = 'first' AND status IN ('confirmed','scheduled')",
    campaignId, fromMailbox,
  ).map((r) => r.id);
  if (targets.length === 0) {
    run("UPDATE emails SET mailbox_id = NULL, status = 'confirmed', scheduled_at = NULL WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(pending));
    return pending.length;
  }
  const assign = assignEqually(pending, targets, mailboxLoad(campaignId, targets), campaignMailboxWeights(campaignId));
  for (const [emailId, mb] of assign) run("UPDATE emails SET mailbox_id = ? WHERE id = ?", mb, emailId);
  return pending.length;
}

/** "Reassign to other Mailboxes" for a failing Mailbox. */
export function reassignFromMailbox(campaignId: number, fromMailbox: number): number {
  const targets = all<{ id: number }>(
    `SELECT m.id FROM campaign_mailboxes cm JOIN mailboxes m ON m.id = cm.mailbox_id
     WHERE cm.campaign_id = ? AND m.id != ? AND m.status = 'ok'`,
    campaignId, fromMailbox,
  ).map((r) => r.id);
  if (targets.length === 0) throw new Error("No other healthy Mailbox in this campaign.");
  return tx(() => moveFirstEmails(campaignId, fromMailbox, targets));
}

function mailboxLoad(campaignId: number, mailboxIds: number[]): Map<number, number> {
  const rows = all<{ mailbox_id: number; n: number }>(
    "SELECT mailbox_id, COUNT(*) AS n FROM emails WHERE campaign_id = ? AND kind = 'first' AND mailbox_id IS NOT NULL AND status IN ('confirmed','scheduled','sending') GROUP BY mailbox_id",
    campaignId,
  );
  const m = new Map(mailboxIds.map((id) => [id, 0]));
  for (const r of rows) if (m.has(r.mailbox_id)) m.set(r.mailbox_id, r.n);
  return m;
}

/** Randomly split n newly drafted leads 50/50 between Variant A and Variant B (coin flip for any odd lead). */
export function pickAbVariants(n: number, rand: () => number = Math.random): ("A" | "B")[] {
  if (n <= 0) return [];
  const half = Math.floor(n / 2);
  const out: ("A" | "B")[] = [...Array<"A">(half).fill("A"), ...Array<"B">(half).fill("B")];
  if (n % 2 === 1) out.push(rand() < 0.5 ? "A" : "B");
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---- drafting ----

export interface Rejection {
  key: string;
  name: string;
  reason: string;
}

export async function draftLeads(campaignId: number, tab: string, refs: { key: string }[]): Promise<{ created: number; rejected: Rejection[] }> {
  const c = getCampaign(campaignId);
  if (c.status === "archived") throw new Error("Campaign is archived");
  const list = await readLeadList(tab, { force: true });
  const rejected: Rejection[] = [];
  const toCreate: { key: string; row: number; org: string; name: string; location: string; to: string }[] = [];
  const seen = new Set<string>();

  for (const { key } of refs) {
    const lead = findLead(list, key);
    const name = lead?.fields[COL.contact] || key;
    if (!lead) { rejected.push({ key, name, reason: "Not found on the sheet (refresh and retry)" }); continue; }
    const to = normalizeEmail(lead.fields[COL.email] ?? "");
    if (!isValidEmail(to)) { rejected.push({ key, name, reason: `No valid email (${lead.fields[COL.email] || "blank"})` }); continue; }
    if (isChecked(lead.fields[COL.emailSent])) { rejected.push({ key, name, reason: "email_sent is already ticked" }); continue; }
    if (isSuppressed(to)) { rejected.push({ key, name, reason: "On the Suppression list" }); continue; }
    const live = get<{ name: string }>(
      `SELECT c.name FROM emails e JOIN campaigns c ON c.id = e.campaign_id
       WHERE (e.to_addr = ? OR (e.lead_tab = ? AND e.lead_key = ?)) AND e.status IN (${LIVE_EMAIL_STATUSES.map(() => "?").join(",")}, 'generating') LIMIT 1`,
      to, tab, key, ...LIVE_EMAIL_STATUSES,
    );
    if (live) { rejected.push({ key, name, reason: `Already in campaign "${live.name}"` }); continue; }
    if (seen.has(to)) { rejected.push({ key, name, reason: "Duplicate address in this selection" }); continue; }
    seen.add(to);
    toCreate.push({
      key,
      row: lead.row,
      org: lead.fields[COL.org] ?? "",
      name: lead.fields[COL.contact] ?? "",
      location: lead.fields["Location"] ?? "",
      to,
    });
  }

  // Randomly split newly drafted leads 50/50 between A and B when A/B testing is enabled,
  // independent of older pre-A/B sent emails so new batches don't get stuck on Variant B.
  const variants = c.ab_enabled ? pickAbVariants(toCreate.length) : toCreate.map(() => "A" as const);

  const ids = tx(() =>
    toCreate.map((l, idx) =>
      run(
        `INSERT INTO emails (campaign_id, kind, lead_tab, lead_key, lead_row, lead_org, lead_name, lead_location, variant, to_addr, status)
         VALUES (?, 'first', ?, ?, ?, ?, ?, ?, ?, ?, 'generating')`,
        campaignId, tab, l.key, l.row, l.org, l.name, l.location, variants[idx], l.to,
      ).lastInsertRowid,
    ),
  );
  void generateDrafts(ids);
  return { created: ids.length, rejected };
}

let queue: number[] = [];
let working = false;
const pendingInstructions = new Map<number, string>();

/** Background LLM generation (keeps HTTP requests short; the UI polls). */
export async function generateDrafts(ids: number[]): Promise<void> {
  queue.push(...ids);
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      await generateOne(id).catch((e) =>
        run("UPDATE emails SET status = 'draft', last_error = ? WHERE id = ?", `Drafting failed: ${(e as Error).message}`.slice(0, 500), id),
      );
    }
  } finally {
    working = false;
  }
}

async function generateOne(id: number): Promise<void> {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", id);
  if (!e || e.status !== "generating") return;
  const instruction = pendingInstructions.get(id);
  pendingInstructions.delete(id);
  const c = getCampaign(e.campaign_id);
  const list = await readLeadList(e.lead_tab);
  const lead = findLead(list, e.lead_key);
  if (!lead) throw new Error("Lead no longer on the sheet");
  const brief = briefOf(c, e.variant);
  let subject = "";
  let body = "";
  if (brief.method === "locked_offer") {
    const plan = planLockedOffer(brief);
    if (!plan.needsLlm) {
      ({ subject, body } = assembleLockedOffer(plan, ""));
    } else {
      const { messages } = buildLockedOfferMessages(brief, lead.fields, senderFirstName(), instruction);
      const content = await chat(messages, { temperature: 0.3 });
      ({ subject, body } = assembleLockedOffer(plan, content));
    }
  } else {
    const content = await chat(buildDraftMessages(brief, lead.fields, senderFirstName(), instruction));
    const out = extractJson<{ subject?: string; body?: string }>(content);
    if (!out?.body) throw new Error("LLM did not return a subject/body JSON");
    subject = String(out.subject ?? "").trim();
    body = String(out.body).trim();
  }
  run(
    "UPDATE emails SET subject = ?, body = ?, status = 'draft', last_error = NULL WHERE id = ? AND status = 'generating'",
    subject, body, id,
  );
}

export function regenerate(emailId: number, instruction?: string, variant?: "A" | "B"): void {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", emailId);
  if (!e || !["draft", "confirmed"].includes(e.status) || e.kind !== "first") throw new Error("Only first-email Drafts can be regenerated");
  const nextVariant = variant === "A" || variant === "B" ? variant : e.variant;
  if (instruction?.trim()) pendingInstructions.set(emailId, instruction.trim());
  else pendingInstructions.delete(emailId);
  run("UPDATE emails SET status = 'generating', mailbox_id = NULL, variant = ?, last_error = NULL WHERE id = ?", nextVariant, emailId);
  void generateDrafts([emailId]);
}

export async function getEmailLeadContext(emailId: number): Promise<{ fields: Record<string, string> | null; tab: string; key: string }> {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", emailId);
  if (!e) throw new Error("Email not found");
  try {
    const list = await readLeadList(e.lead_tab);
    const lead = findLead(list, e.lead_key);
    return { fields: lead?.fields ?? null, tab: e.lead_tab, key: e.lead_key };
  } catch {
    return { fields: null, tab: e.lead_tab, key: e.lead_key };
  }
}

export function updateEmail(emailId: number, patch: { subject?: string; body?: string; to_addr?: string }): void {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", emailId);
  if (!e || !["draft", "confirmed", "scheduled", "failed"].includes(e.status)) throw new Error("This email can no longer be edited");
  if (patch.to_addr !== undefined && !isValidEmail(patch.to_addr)) throw new Error("Invalid address");
  run(
    "UPDATE emails SET subject = ?, body = ?, to_addr = ? WHERE id = ?",
    patch.subject ?? e.subject, patch.body ?? e.body, patch.to_addr ? normalizeEmail(patch.to_addr) : e.to_addr, emailId,
  );
}

/** Remove an unsent email (frees the Lead for another Campaign). */
export function discardEmail(emailId: number): void {
  const e = get<EmailRow>("SELECT * FROM emails WHERE id = ?", emailId);
  if (!e) return;
  if (["sent", "bounced", "sending"].includes(e.status)) throw new Error("Sent emails can't be discarded");
  run("DELETE FROM emails WHERE id = ?", emailId);
}

/** Discard every Draft of a Campaign (including ones still being written). Returns how many. */
export function discardAllDrafts(campaignId: number): number {
  getCampaign(campaignId);
  return run("DELETE FROM emails WHERE campaign_id = ? AND status IN ('draft','generating')", campaignId).changes;
}

/**
 * App side of deleting Leads from the sheet: unsent emails for them are cancelled and pending sheet
 * ticks dropped. Sent history stays, so stats and Reply matching keep working.
 */
export function forgetLeads(tab: string, keys: string[]): number {
  let cancelled = 0;
  tx(() => {
    for (const k of keys) {
      cancelled += run(
        "UPDATE emails SET status = 'cancelled', last_error = 'Lead deleted from the sheet' WHERE lead_tab = ? AND lead_key = ? AND status IN ('draft','generating','confirmed','scheduled','failed')",
        tab, k,
      ).changes;
      run("DELETE FROM sheet_writes WHERE lead_tab = ? AND lead_key = ?", tab, k);
    }
  });
  return cancelled;
}

/** Retry a failed email: back to confirmed, ready to be scheduled again. */
export function retryFailed(emailId: number): void {
  run("UPDATE emails SET status = 'confirmed', attempts = 0, last_error = NULL, scheduled_at = NULL WHERE id = ? AND status = 'failed'", emailId);
}

export function confirm(campaignId: number, ids: number[] | "all"): number {
  const mailboxes = campaignMailboxIds(campaignId);
  if (mailboxes.length === 0) throw new Error("Pick at least one Mailbox for this campaign first.");
  // Follow-ups belong to the Follow-up module (ADR 0003): it confirms them straight into its own
  // sending window. A Campaign only ever confirms first emails, so a Follow-up draft can never be
  // left 'confirmed' with no time and no scheduler to pick it up.
  const drafts = all<{ id: number }>(
    "SELECT id FROM emails WHERE campaign_id = ? AND kind = 'first' AND status = 'draft' AND body != '' AND subject != '' ORDER BY id",
    campaignId,
  ).map((r) => r.id).filter((id) => ids === "all" || ids.includes(id));
  return tx(() => {
    const assign = assignEqually(drafts, mailboxes, mailboxLoad(campaignId, mailboxes), campaignMailboxWeights(campaignId));
    for (const [id, mb] of assign) run("UPDATE emails SET status = 'confirmed', mailbox_id = ? WHERE id = ?", mb, id);
    return drafts.length;
  });
}

export function unconfirm(emailId: number): void {
  run("UPDATE emails SET status = 'draft', mailbox_id = NULL, scheduled_at = NULL WHERE id = ? AND status IN ('confirmed','scheduled') AND kind = 'first'", emailId);
}

/** Fill in lead_location from the Google Sheet for older pending drafts that don't have it yet. */
export async function backfillLeadLocations(campaignId: number): Promise<void> {
  const missing = all<{ id: number; lead_tab: string; lead_key: string }>(
    "SELECT id, lead_tab, lead_key FROM emails WHERE campaign_id = ? AND kind = 'first' AND status IN ('confirmed','scheduled') AND lead_location = ''",
    campaignId,
  );
  if (missing.length === 0) return;
  for (const tab of new Set(missing.map((m) => m.lead_tab))) {
    try {
      const list = await readLeadList(tab);
      for (const m of missing.filter((x) => x.lead_tab === tab)) {
        const lead = findLead(list, m.lead_key);
        const loc = (lead?.fields["Location"] ?? "").trim();
        if (loc) run("UPDATE emails SET lead_location = ? WHERE id = ?", loc, m.id);
      }
    } catch { /* sheet unavailable: fall back gracefully */ }
  }
}

export interface ScheduleOptions {
  businessHours?: boolean;
  fallbackTz?: string;
}

/**
 * Give first emails without a time yet a random time inside the period, per Mailbox. Emails that
 * are already scheduled keep their time unless `includeScheduled` is set. When `businessHours` is
 * true, each email is placed inside 9:00-17:00 in its lead's resolved local timezone.
 */
export function schedule(
  campaignId: number,
  startIso: string,
  endIso: string,
  force: boolean,
  includeScheduled = false,
  options: ScheduleOptions = {},
) {
  const c = getCampaign(campaignId);
  if (c.status === "archived") throw new Error("Campaign is archived");
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new Error("Invalid period");
  if (end <= start) throw new Error("Period end must be after its start");
  if (end.getTime() < Date.now()) throw new Error("Period is in the past");

  const mailboxes = campaignMailboxIds(campaignId);
  const pending = all<{ id: number; mailbox_id: number | null; lead_location: string }>(
    `SELECT id, mailbox_id, lead_location FROM emails WHERE campaign_id = ? AND kind = 'first'
       AND status IN ('confirmed'${includeScheduled ? ",'scheduled'" : ""}) ORDER BY id`,
    campaignId,
  );
  if (pending.length === 0) {
    throw new Error(includeScheduled
      ? "Nothing to schedule: confirm some Drafts first."
      : "Nothing waiting for a time: every queued email is already scheduled.");
  }

  // When rescheduling everything (includeScheduled), rebalance all pending emails across the current
  // campaign mailboxes; otherwise only assign mailboxes for orphans whose mailbox left the campaign.
  const toAssign = includeScheduled
    ? pending
    : pending.filter((p) => p.mailbox_id === null || !mailboxes.includes(p.mailbox_id));
  const reassigned = toAssign.length
    ? assignEqually(
        toAssign.map((o) => o.id),
        mailboxes,
        includeScheduled ? new Map() : mailboxLoad(campaignId, mailboxes),
        campaignMailboxWeights(campaignId),
      )
    : new Map<number, number>();
  const byMailbox = new Map<number, { id: number; lead_location: string }[]>();
  for (const p of pending) {
    const mb = reassigned.get(p.id) ?? p.mailbox_id!;
    byMailbox.set(mb, [...(byMailbox.get(mb) ?? []), { id: p.id, lead_location: p.lead_location }]);
  }

  const effectiveStart = new Date(Math.max(start.getTime(), Date.now()));
  const limitOf = (m: number) => get<{ daily_limit: number }>("SELECT daily_limit FROM mailboxes WHERE id = ?", m)?.daily_limit ?? 30;
  const capOf = (m: number) => get<{ hard_cap: number | null }>("SELECT hard_cap FROM mailboxes WHERE id = ?", m)?.hard_cap ?? null;
  // the Daily limit is per Mailbox, so anything else already queued on it in this period counts too
  const batch = new Set(pending.map((p) => p.id));
  const fromOthers = (m: number) => all<{ id: number }>(
    `SELECT id FROM emails WHERE mailbox_id = ? AND kind = 'first'
       AND status = 'scheduled' AND scheduled_at >= ? AND scheduled_at <= ?`,
    m, effectiveStart.toISOString(), end.toISOString(),
  ).filter((r) => !batch.has(r.id)).length;
  const others = new Map([...byMailbox.keys()].map((m) => [m, fromOthers(m)]));
  const warnings = dailyVolumeWarnings(new Map([...byMailbox].map(([m, items]) => [m, items.length + others.get(m)!])), effectiveStart, end, limitOf).map((w) => ({
    ...w,
    others: others.get(w.mailboxId) ?? 0,
    hardCap: capOf(w.mailboxId),
    email: get<{ email: string }>("SELECT email FROM mailboxes WHERE id = ?", w.mailboxId)?.email ?? String(w.mailboxId),
  }));
  if (warnings.length && !force) return { applied: false, warnings, count: pending.length };

  // Precompute scheduled times before opening the transaction so any business-hours error fails cleanly.
  const planned: { id: number; mb: number; at: Date }[] = [];
  const fallbackTz = options.fallbackTz || DEFAULT_FALLBACK_TZ;
  for (const [mb, items] of byMailbox) {
    if (!options.businessHours) {
      const times = randomTimes(items.length, effectiveStart, end);
      items.forEach((it, i) => planned.push({ id: it.id, mb, at: times[i] }));
    } else {
      // Group this mailbox's emails by resolved lead timezone and spread each group inside its 9:00-17:00 local windows.
      const byTz = new Map<string, number[]>();
      for (const it of items) {
        const { tz } = resolveTimezone(it.lead_location, fallbackTz);
        byTz.set(tz, [...(byTz.get(tz) ?? []), it.id]);
      }
      for (const [tz, ids] of byTz) {
        const wins = businessWindows(effectiveStart, end, tz, 9, 17);
        if (wins.length === 0) {
          throw new Error(`No 9:00–17:00 business hours for ${tz} fall inside the chosen period. Widen the period or turn off auto business hours.`);
        }
        const times = randomTimesInWindows(ids.length, wins);
        ids.forEach((id, i) => planned.push({ id, mb, at: times[i] }));
      }
    }
  }

  // a Campaign keeps its overall span: a later batch widens the period instead of replacing it
  const later = (a: string | null, b: Date) => (a && Date.parse(a) > b.getTime() ? a : b.toISOString());
  const earlier = (a: string | null, b: Date) => (a && Date.parse(a) < b.getTime() ? a : b.toISOString());
  const periodStart = earlier(c.period_start, effectiveStart);
  const periodEnd = later(c.period_end, end);
  // scheduling never unpauses: a paused Campaign stays paused until Resume
  const status = c.status === "paused" ? "paused" : "running";
  tx(() => {
    for (const p of planned) {
      run("UPDATE emails SET mailbox_id = ?, status = 'scheduled', scheduled_at = ?, last_error = NULL WHERE id = ?", p.mb, p.at.toISOString(), p.id);
    }
    run("UPDATE campaigns SET status = ?, period_start = ?, period_end = ? WHERE id = ?", status, periodStart, periodEnd, campaignId);
  });
  return { applied: true, warnings, count: pending.length, status };
}

export function setState(campaignId: number, action: "pause" | "resume" | "archive"): void {
  const c = getCampaign(campaignId);
  if (action === "pause" && c.status === "running") run("UPDATE campaigns SET status = 'paused' WHERE id = ?", campaignId);
  else if (action === "resume" && c.status === "paused") run("UPDATE campaigns SET status = 'running' WHERE id = ?", campaignId);
  else if (action === "archive") {
    tx(() => {
      // Follow-ups are not part of a Campaign's lifecycle (ADR 0003): only first emails are cancelled.
      run("UPDATE emails SET status = 'cancelled' WHERE campaign_id = ? AND kind = 'first' AND status IN ('draft','generating','confirmed','scheduled')", campaignId);
      run("UPDATE campaigns SET status = 'archived' WHERE id = ?", campaignId);
    });
  } else throw new Error(`Can't ${action} a campaign that is ${c.status}`);
}

/**
 * Manual Follow-up: typed by hand, sent as soon as the Mailbox's Daily limit allows, from the same
 * Mailbox in the same thread. A Lead gets at most one Follow-up, manual or prepared.
 */
export function manualFollowup(parentId: number, body: string, subject?: string): number {
  const parent = get<EmailRow>("SELECT * FROM emails WHERE id = ?", parentId);
  if (!parent || parent.status !== "sent") throw new Error("Follow-ups can only be sent on a sent email");
  if (!body.trim()) throw new Error("Follow-up text is empty");
  if (isSuppressed(parent.to_addr)) throw new Error("That address is on the Suppression list");
  const existing = get<{ status: string }>(
    "SELECT status FROM emails WHERE kind = 'followup' AND lead_tab = ? AND lead_key = ? AND status != 'cancelled' LIMIT 1",
    parent.lead_tab, parent.lead_key,
  );
  if (existing) throw new Error(`This Lead already has a Follow-up (${existing.status}); edit it on the Follow-ups tab.`);
  const root = rootOf(parent);
  const subj = subject?.trim() || (/^re:/i.test(root.subject) ? root.subject : `Re: ${root.subject}`);
  return run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_row, lead_org, lead_name, to_addr, subject, body, status, scheduled_at)
     VALUES (?, ?, 'followup', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`,
    parent.campaign_id, parent.mailbox_id, parent.id, parent.lead_tab, parent.lead_key, parent.lead_row, parent.lead_org, parent.lead_name,
    parent.to_addr, subj, body.trim(), nowIso(),
  ).lastInsertRowid;
}

export function rootOf(e: EmailRow): EmailRow {
  let cur = e;
  while (cur.parent_email_id) {
    const p = get<EmailRow>("SELECT * FROM emails WHERE id = ?", cur.parent_email_id);
    if (!p) break;
    cur = p;
  }
  return cur;
}

export function campaignDetail(id: number) {
  const c = getCampaign(id);
  const emails = all<EmailRow & { mailbox_email: string | null; replied: number }>(
    `SELECT e.*, m.email AS mailbox_email,
       EXISTS (SELECT 1 FROM replies r WHERE r.lead_key = e.lead_key AND r.lead_tab = e.lead_tab AND r.kind = 'reply') AS replied
     FROM emails e LEFT JOIN mailboxes m ON m.id = e.mailbox_id
     WHERE e.campaign_id = ? AND e.status != 'cancelled' ORDER BY COALESCE(e.scheduled_at, e.created_at), e.id`,
    id,
  ).map((e) => ({
    ...e,
    resolved_tz: e.lead_location ? resolveTimezone(e.lead_location).tz : null,
  }));
  return {
    campaign: {
      ...c,
      model_emails: JSON.parse(c.model_emails || "[]") as string[],
      ab_enabled: Boolean(c.ab_enabled),
      variant_b: parseVariantB(c),
    },
    mailboxIds: campaignMailboxIds(id),
    mailboxWeights: Object.fromEntries(campaignMailboxWeights(id)),
    attachments: listCampaignAttachments(id),
    abStats: c.ab_enabled || emails.some((e) => e.variant === "B") ? campaignAbStats(id) : [],
    emails,
  };
}
