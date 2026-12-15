// Reusable file attachments stored under DATA_DIR/attachments and linked to campaigns.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { all, dataDir, get, run, type AttachmentRow } from "./db.ts";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

function attachmentsDir(): string {
  const dir = path.join(dataDir(), "attachments");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export interface CampaignAttachment extends AttachmentRow {
  include_in_followups: number;
}

export function listAttachments(): AttachmentRow[] {
  return all<AttachmentRow>("SELECT * FROM attachments ORDER BY created_at DESC, id DESC");
}

export function getAttachment(id: number): AttachmentRow | undefined {
  return get<AttachmentRow>("SELECT * FROM attachments WHERE id = ?", id);
}

export function saveAttachment(input: {
  name?: string;
  filename: string;
  mimeType: string;
  content: Buffer;
}): AttachmentRow {
  const filename = path.basename(input.filename || "attachment").replace(/[^\w.\- ()]/g, "_").slice(0, 180) || "attachment";
  if (input.content.length === 0) throw new Error("File is empty");
  if (input.content.length > MAX_ATTACHMENT_BYTES) throw new Error("File exceeds 10 MB limit");
  const storedName = `${randomUUID()}-${filename}`;
  const fullPath = path.join(attachmentsDir(), storedName);
  fs.writeFileSync(fullPath, input.content);
  const id = run(
    `INSERT INTO attachments (name, filename, mime_type, size_bytes, storage_path)
     VALUES (?, ?, ?, ?, ?)`,
    (input.name ?? "").trim() || filename,
    filename,
    input.mimeType || "application/octet-stream",
    input.content.length,
    storedName,
  ).lastInsertRowid;
  return getAttachment(id)!;
}

export function deleteAttachment(id: number): void {
  const row = getAttachment(id);
  if (!row) return;
  run("DELETE FROM attachments WHERE id = ?", id);
  const fullPath = path.join(attachmentsDir(), row.storage_path);
  try { fs.unlinkSync(fullPath); } catch { /* already gone */ }
}

export function listCampaignAttachments(campaignId: number): CampaignAttachment[] {
  return all<CampaignAttachment>(
    `SELECT a.*, ca.include_in_followups
     FROM campaign_attachments ca
     JOIN attachments a ON a.id = ca.attachment_id
     WHERE ca.campaign_id = ?
     ORDER BY a.id`,
    campaignId,
  );
}

export function attachToCampaign(campaignId: number, attachmentId: number, includeInFollowups = false): void {
  if (!getAttachment(attachmentId)) throw new Error("Attachment not found");
  run(
    `INSERT INTO campaign_attachments (campaign_id, attachment_id, include_in_followups)
     VALUES (?, ?, ?)
     ON CONFLICT(campaign_id, attachment_id) DO UPDATE SET include_in_followups = excluded.include_in_followups`,
    campaignId,
    attachmentId,
    includeInFollowups ? 1 : 0,
  );
}

export function detachFromCampaign(campaignId: number, attachmentId: number): void {
  run("DELETE FROM campaign_attachments WHERE campaign_id = ? AND attachment_id = ?", campaignId, attachmentId);
}

export function copyCampaignAttachments(fromCampaignId: number, toCampaignId: number): void {
  const rows = all<{ attachment_id: number; include_in_followups: number }>(
    "SELECT attachment_id, include_in_followups FROM campaign_attachments WHERE campaign_id = ?",
    fromCampaignId,
  );
  for (const r of rows) {
    run(
      "INSERT OR IGNORE INTO campaign_attachments (campaign_id, attachment_id, include_in_followups) VALUES (?, ?, ?)",
      toCampaignId,
      r.attachment_id,
      r.include_in_followups,
    );
  }
}

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

/** Load nodemailer-ready attachments for a campaign email (first or followup). */
export function loadAttachmentsForEmail(campaignId: number, kind: "first" | "followup"): MailAttachment[] {
  const rows = listCampaignAttachments(campaignId).filter((a) => kind === "first" || Boolean(a.include_in_followups));
  const out: MailAttachment[] = [];
  for (const r of rows) {
    const fullPath = path.join(attachmentsDir(), r.storage_path);
    if (!fs.existsSync(fullPath)) continue;
    out.push({
      filename: r.filename,
      content: fs.readFileSync(fullPath),
      contentType: r.mime_type,
    });
  }
  return out;
}
