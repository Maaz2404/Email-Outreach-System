import { handle, body } from "@/lib/http.ts";
import { deleteLeads, readLeadList, writeBulkLeadFields, writeLeadFields } from "@/lib/sheets.ts";
import { forgetLeads } from "@/lib/campaigns.ts";
import { EDITABLE_COLUMNS, TRACKING_COLUMNS, COL, trackingColumnsFor } from "@/lib/sheetSchema.ts";
import { all } from "@/lib/db.ts";
import { isValidEmail } from "@/lib/leadIdentity.ts";

export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab");
  if (!tab) throw new Error("tab is required");
  const list = await readLeadList(tab, { force: url.searchParams.get("refresh") === "1" });
  // app-side state per Lead: the campaign it is in and its first email's status there
  const rows = all<{ lead_key: string; status: string; campaign: string }>(
    `SELECT e.lead_key, e.status, c.name AS campaign FROM emails e JOIN campaigns c ON c.id = e.campaign_id
     WHERE e.lead_tab = ? AND e.kind = 'first' AND e.status != 'cancelled' ORDER BY e.id`,
    tab,
  );
  const app: Record<string, { status: string; campaign: string }> = {};
  for (const r of rows) app[r.lead_key] = { status: r.status, campaign: r.campaign };
  return { header: list.header, leads: list.leads, app, editable: [...EDITABLE_COLUMNS], tracking: trackingColumnsFor(list.headerMap) };
});

export const PATCH = handle(async (req: Request) => {
  const b = await body<{ tab: string; key?: string; keys?: string[]; row?: number; column: string; value: string | boolean }>(req);
  if (!EDITABLE_COLUMNS.has(b.column)) throw new Error(`"${b.column}" is read-only in the app`);
  let value: string | boolean = b.value;
  if (TRACKING_COLUMNS.includes(b.column)) value = value === true || value === "TRUE";
  else value = String(value ?? "").trim();

  if (Array.isArray(b.keys)) {
    if (!TRACKING_COLUMNS.includes(b.column)) throw new Error(`Bulk edit is only supported for progress checkboxes`);
    if (b.keys.length === 0) throw new Error("Select at least one lead");
    const r = await writeBulkLeadFields(b.tab, b.keys, { [b.column]: value });
    return { ok: true, ...r };
  }

  if (!b.key) throw new Error("key is required");
  const text = String(value);
  if (b.column === COL.email && text && text !== "Not found" && !isValidEmail(text)) throw new Error("Not a valid email address");
  if (b.column === COL.linkedin && text && text !== "Not found" && !/linkedin\.com\/in\//i.test(text))
    throw new Error("LinkedIn must be a linkedin.com/in/ URL or Not found");
  const row = await writeLeadFields(b.tab, b.key, b.row ?? null, { [b.column]: value });
  return { ok: true, row };
});

/** DELETE {tab, keys}: remove the rows from the sheet (copied to "Deleted leads" first). */
export const DELETE = handle(async (req: Request) => {
  const b = await body<{ tab: string; keys: string[] }>(req);
  if (!b.tab || !Array.isArray(b.keys) || b.keys.length === 0) throw new Error("tab and keys are required");
  const keys = b.keys.map(String);
  if (all<{ n: number }>(
    `SELECT 1 AS n FROM emails WHERE lead_tab = ? AND status = 'sending' AND lead_key IN (${keys.map(() => "?").join(",")})`, b.tab, ...keys,
  ).length) throw new Error("One of these Leads is being sent to right now; try again in a minute.");
  const r = await deleteLeads(b.tab, keys);
  const cancelled = forgetLeads(b.tab, keys);
  return { ...r, cancelled };
});
