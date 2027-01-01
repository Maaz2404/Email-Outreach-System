// Google Sheets I/O. The sheet is the source of truth for Lead data; nothing is copied locally
// except a short read cache.
import fs from "node:fs";
import { JWT } from "google-auth-library";
import {
  COL, STANDARD_HEADER, TRACKING_COLUMNS, colLetter, mapHeader, mapWriteToSheet, rowsToLeads, tabRange,
  type HeaderMap, type Lead,
} from "./sheetSchema.ts";
import { isValidEmail, normalizeEmail } from "./leadIdentity.ts";

const API = "https://sheets.googleapis.com/v4/spreadsheets";

let client: JWT | null = null;

export function sheetsConfigured(): boolean {
  return Boolean(process.env.SHEET_ID && (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_FILE));
}

function auth(): JWT {
  if (client) return client;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || (process.env.GOOGLE_SERVICE_ACCOUNT_FILE && fs.readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE, "utf8"));
  if (!raw) throw new Error("Google service account is not configured.");
  const sa = JSON.parse(raw) as { client_email: string; private_key: string };
  client = new JWT({ email: sa.client_email, key: sa.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  return client;
}

export function serviceAccountEmail(): string | null {
  try {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || (process.env.GOOGLE_SERVICE_ACCOUNT_FILE && fs.readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE, "utf8"));
    return raw ? (JSON.parse(raw).client_email as string) : null;
  } catch {
    return null;
  }
}

function sheetId(): string {
  const id = process.env.SHEET_ID;
  if (!id) throw new Error("SHEET_ID is not set.");
  return id;
}

export async function sheetsCall<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown, params?: Record<string, string>): Promise<T> {
  const url = new URL(`${API}/${sheetId()}${path}`);
  for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
  const res = await auth().request<T>({ url: url.toString(), method, data: body });
  return res.data;
}

const call = sheetsCall;

// ---- tabs ----
export async function listLeadTabs(): Promise<{ sheetId: number; title: string }[]> {
  const data = await call<{ sheets: { properties: { sheetId: number; title: string } }[] }>("GET", "", undefined, {
    fields: "sheets.properties(sheetId,title)",
  });
  return data.sheets
    .map((s) => s.properties)
    .filter((p) => p.title !== "ICPs" && p.title !== DELETED_TAB && p.title !== "LinkedIn Queue" && !/backup/i.test(p.title));
}

export async function allSheetTabs(): Promise<{ sheetId: number; title: string }[]> {
  const data = await call<{ sheets: { properties: { sheetId: number; title: string } }[] }>("GET", "", undefined, {
    fields: "sheets.properties(sheetId,title)",
  });
  return data.sheets.map((s) => s.properties);
}

const allTabs = allSheetTabs;

/** Deleted rows are copied here first, so a delete from the app can always be undone by hand. */
export const DELETED_TAB = "Deleted leads";

export async function createLeadList(title: string): Promise<void> {
  const reply = await call<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>("POST", ":batchUpdate", {
    requests: [{ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1, columnCount: STANDARD_HEADER.length } } } }],
  });
  const sid = reply.replies[0].addSheet.properties.sheetId;
  await call("PUT", `/values/${encodeURIComponent(tabRange(title, "A1"))}`, { values: [STANDARD_HEADER] }, { valueInputOption: "RAW" });
  const first = STANDARD_HEADER.indexOf(TRACKING_COLUMNS[0] as (typeof STANDARD_HEADER)[number]);
  await call("POST", ":batchUpdate", {
    requests: [
      {
        repeatCell: {
          range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true } } },
          fields: "userEnteredFormat.textFormat.bold",
        },
      },
      {
        setDataValidation: {
          range: { sheetId: sid, startRowIndex: 1, endRowIndex: 1000, startColumnIndex: first, endColumnIndex: first + TRACKING_COLUMNS.length },
          rule: { condition: { type: "BOOLEAN" } },
        },
      },
    ],
  });
}

// ---- reading ----
interface LeadList {
  tab: string;
  header: string[];
  headerMap: HeaderMap;
  leads: Lead[];
  readAt: number;
}

const cache = new Map<string, LeadList>();
const CACHE_MS = 30_000;

export async function readLeadList(tab: string, opts: { force?: boolean } = {}): Promise<LeadList> {
  const hit = cache.get(tab);
  if (hit && !opts.force && Date.now() - hit.readAt < CACHE_MS) return hit;
  const data = await call<{ values?: unknown[][] }>("GET", `/values/${encodeURIComponent(tabRange(tab))}`);
  const { header, leads } = rowsToLeads(data.values ?? []);
  const list = { tab, header, headerMap: mapHeader(header), leads, readAt: Date.now() };
  cache.set(tab, list);
  return list;
}

export function findLead(list: LeadList, key: string): Lead | undefined {
  return list.leads.find((l) => l.key === key);
}

// ---- writing ----
export type CellValue = string | boolean;

/**
 * Write cells for one Lead. The remembered row number is only a hint: it is checked against
 * Website + Contact first, and the tab is re-read to relocate the Lead if rows moved.
 */
export async function writeLeadFields(tab: string, key: string, rowHint: number | null, updates: Record<string, CellValue>): Promise<number> {
  let list = await readLeadList(tab);
  const { headerMap } = list;
  const sheetUpdates = mapWriteToSheet(headerMap, updates);
  for (const col of Object.keys(sheetUpdates)) if (!headerMap.has(col)) throw new Error(`Column "${col}" not found on tab "${tab}".`);

  let row: number | null = null;
  if (rowHint) {
    const last = colLetter(Math.max(...headerMap.values()));
    const data = await call<{ values?: unknown[][] }>("GET", `/values/${encodeURIComponent(tabRange(tab, `A${rowHint}:${last}${rowHint}`))}`);
    const { leads } = rowsToLeads([list.header, ...(data.values ?? [[]])]);
    if (leads[0]?.key === key) row = rowHint;
  }
  if (row === null) {
    list = await readLeadList(tab, { force: true });
    const lead = findLead(list, key);
    if (!lead) throw new Error(`Lead ${key} not found on tab "${tab}".`);
    row = lead.row;
  }

  await call("POST", "/values:batchUpdate", {
    valueInputOption: "USER_ENTERED",
    data: Object.entries(sheetUpdates).map(([col, value]) => ({
      range: tabRange(tab, `${colLetter(headerMap.get(col)!)}${row}`),
      values: [[value]],
    })),
  });

  // keep the cache coherent (both canonical and raw sheet fields)
  const cached = cache.get(tab)?.leads.find((l) => l.key === key);
  if (cached) {
    for (const [col, value] of Object.entries(updates)) cached.fields[col] = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
    for (const [col, value] of Object.entries(sheetUpdates)) cached.fields[col] = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
  }
  return row;
}

/**
 * Write the same cell update(s) to multiple Leads on a tab in a single batchUpdate call.
 * Re-reads the tab first so row numbers are guaranteed accurate.
 */
export async function writeBulkLeadFields(
  tab: string,
  keys: string[],
  updates: Record<string, CellValue>,
): Promise<{ updated: number; missing: string[] }> {
  const uniq = [...new Set(keys.map(String).filter(Boolean))];
  if (uniq.length === 0) return { updated: 0, missing: [] };
  const list = await readLeadList(tab, { force: true });
  const { headerMap } = list;
  const sheetUpdates = mapWriteToSheet(headerMap, updates);
  for (const col of Object.keys(sheetUpdates)) if (!headerMap.has(col)) throw new Error(`Column "${col}" not found on tab "${tab}".`);

  const wanted = new Set(uniq);
  const found = list.leads.filter((l) => wanted.has(l.key));
  const missing = uniq.filter((k) => !found.some((l) => l.key === k));
  if (found.length === 0) return { updated: 0, missing };

  const data = found.flatMap((lead) =>
    Object.entries(sheetUpdates).map(([col, value]) => ({
      range: tabRange(tab, `${colLetter(headerMap.get(col)!)}${lead.row}`),
      values: [[value]],
    })),
  );
  await call("POST", "/values:batchUpdate", { valueInputOption: "USER_ENTERED", data });

  const cachedList = cache.get(tab);
  if (cachedList) {
    const foundSet = new Set(found.map((l) => l.key));
    for (const cached of cachedList.leads) {
      if (!foundSet.has(cached.key)) continue;
      for (const [col, value] of Object.entries(updates)) cached.fields[col] = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
      for (const [col, value] of Object.entries(sheetUpdates)) cached.fields[col] = typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : value;
    }
  }
  return { updated: found.length, missing };
}

// ---- deleting ----

/**
 * Delete Leads (by Website + Contact key) from a tab. Each row is first appended, unchanged, to the
 * "Deleted leads" tab with where it came from and when; then the rows are removed bottom-up in one
 * request. Rows are located by a fresh read just before deleting, so sorting the sheet is safe.
 */
export async function deleteLeads(tab: string, keys: string[]): Promise<{ deleted: number; missing: string[] }> {
  if (tab === DELETED_TAB) throw new Error("Rows in the Deleted leads tab can only be removed in the sheet itself.");
  const tabs = await allTabs();
  const source = tabs.find((t) => t.title === tab);
  if (!source) throw new Error(`Tab "${tab}" not found.`);
  let list = await readLeadList(tab, { force: true });
  const wanted = new Set(keys);
  const found = list.leads.filter((l) => wanted.has(l.key));
  const missing = keys.filter((k) => !found.some((l) => l.key === k));
  if (found.length === 0) return { deleted: 0, missing };

  // 1. archive copy
  if (!tabs.some((t) => t.title === DELETED_TAB)) {
    await call("POST", ":batchUpdate", { requests: [{ addSheet: { properties: { title: DELETED_TAB, gridProperties: { frozenRowCount: 1 } } } }] });
    await call("PUT", `/values/${encodeURIComponent(tabRange(DELETED_TAB, "A1"))}`, { values: [["Deleted from", "Deleted at", ...STANDARD_HEADER]] }, { valueInputOption: "RAW" });
  }
  const stamp = new Date().toISOString();
  await call("POST", `/values/${encodeURIComponent(tabRange(DELETED_TAB, "A1"))}:append`, {
    values: found.map((l) => [tab, stamp, ...STANDARD_HEADER.map((h) => l.fields[h] ?? "")]),
  }, { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" });

  // 2. delete, re-locating rows right before (they may have moved while archiving)
  list = await readLeadList(tab, { force: true });
  const rows = list.leads.filter((l) => wanted.has(l.key)).map((l) => l.row).sort((a, b) => b - a);
  if (rows.length) {
    await call("POST", ":batchUpdate", {
      requests: rows.map((r) => ({ deleteDimension: { range: { sheetId: source.sheetId, dimension: "ROWS", startIndex: r - 1, endIndex: r } } })),
    });
  }
  cache.delete(tab);
  return { deleted: rows.length, missing };
}

// ---- cross-tab index of emailed addresses (for Reply matching) ----
export interface EmailedLead {
  tab: string;
  key: string;
  row: number;
  org: string;
}

let emailedCache: { at: number; byAddress: Map<string, EmailedLead> } | null = null;

export async function emailedLeadsIndex(): Promise<Map<string, EmailedLead>> {
  if (emailedCache && Date.now() - emailedCache.at < 10 * 60_000) return emailedCache.byAddress;
  const byAddress = new Map<string, EmailedLead>();
  for (const t of await listLeadTabs()) {
    const list = await readLeadList(t.title);
    for (const l of list.leads) {
      const addr = normalizeEmail(l.fields[COL.email] ?? "");
      if (isValidEmail(addr) && (l.fields[COL.emailSent] ?? "").toUpperCase() === "TRUE")
        byAddress.set(addr, { tab: t.title, key: l.key, row: l.row, org: l.fields[COL.org] ?? "" });
    }
  }
  emailedCache = { at: Date.now(), byAddress };
  return byAddress;
}
