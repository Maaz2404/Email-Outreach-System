// LinkedIn Queue tab I/O & pure helpers. Source of truth is the "LinkedIn Queue" tab
// in the Lead Engine Google Sheet (columns A–P).
import { colLetter, mapHeader, tabRange } from "./sheetSchema.ts";
import { allSheetTabs, sheetsCall, sheetsConfigured } from "./sheets.ts";

export const LINKEDIN_QUEUE_TAB = "LinkedIn Queue";

export const LINKEDIN_QUEUE_HEADERS = [
  "Date added",
  "Name",
  "Job title",
  "Company",
  "Website",
  "Est. size / revenue",
  "Location",
  "LinkedIn URL",
  "Signal type",
  "Signal age",
  "Signal summary",
  "Signal URL",
  "Warm-up comment",
  "DM draft",
  "Status",
  "Notes",
] as const;

export const LINKEDIN_STATUSES = [
  "New",
  "Warmed",
  "Connected",
  "Accepted",
  "DM Sent",
  "Replied",
  "Skipped",
] as const;

export type LinkedInStatus = (typeof LINKEDIN_STATUSES)[number];

export const LINKEDIN_SIGNALS = [
  "Post Ask",
  "Creator Comment",
  "Active Ad",
  "Hiring",
  "Review Pain",
] as const;

export type LinkedInSignal = (typeof LINKEDIN_SIGNALS)[number];

export interface LinkedInQueueItem {
  row: number; // 1-based sheet row
  date_added: string;
  name: string;
  job_title: string;
  company: string;
  website: string;
  size_revenue: string;
  location: string;
  linkedin_url: string;
  signal_type: string;
  signal_age: string;
  signal_summary: string;
  signal_url: string;
  warm_up_comment: string;
  dm_draft: string;
  status: LinkedInStatus;
  notes: string;
}

export type LinkedInQueueItemInput = Omit<LinkedInQueueItem, "row">;

export interface LinkedInQueueResponse {
  configured: boolean;
  tab: string;
  rows: LinkedInQueueItem[];
  prompt: string;
}

export const LINKEDIN_INTENT_PROMPT = `Run the linkedin-intent-queue workflow to populate the "LinkedIn Queue" tab in the Lead Engine Google Sheet (columns A:P).

Rules:
- Time window: past 24–48 hours ONLY for all posts, comments, job spikes, and negative reviews. Discard anything older than 48h.
- ICP (industry-agnostic, global): any $2M–$10M non-enterprise SMB (~15–80 staff proxy). Exclude Fortune 500/public/mega-chains (>150 staff or >$20M rev), solo/micro (<$500K rev or <8 staff), recruiters/staffing, and agencies/SaaS pitching automation.
- Decision-makers only: Founder, Co-founder, Owner, CEO, COO, Managing Director, VP/Head of Ops, Practice/General Manager, Head of Sales/Growth with a verified linkedin.com/in/ URL.
- Account safety: run 100% off-session via $0.00 Treg :free + Monid APIs. Never open or automate a logged-in LinkedIn session.
- Quantity: NO cap — add every qualifying lead that passes all filters within the daily $0.00 pools.

Check all 5 intent streams:
1. Post Ask (24–48h): treg.linkedin.search.posts:free for buying/pain phrases ("anyone recommend", "looking for automation", "WhatsApp", "missed calls", "manual data entry", "order entry", "leads slipping", "CRM", "customer support overload").
2. Creator Comment (24–48h): treg.linkedin.post.detail:free pulling commenters (ignore likes) on recent high-engagement ops/lead-response/WhatsApp/workflow posts.
3. Active Ad (last 30d ads + recent activity): crawl4ai.linkedin.search.ads:free + treg.meta-ads.library.search:free → resolve Founder/COO/Ops Lead via treg.people.search:free + treg.linkedin.user.profile:free.
4. Hiring (24–48h): anyapi.linkedin.search.jobs:free + hirebase.companies.jobs:free for SMBs hiring manual admin, customer support, receptionist, or order-entry coordinators.
5. Review Pain (24–48h): treg.google.maps.reviews:free + crawl4ai.trustpilot.business.reviews:free for fresh 1–3★ complaints about slow responses / missed calls / unanswered messages → map to Founder/Ops Lead /in/.

Qualify, dedupe & draft:
- Read "LinkedIn Queue!A1:P" first (create tab with bold frozen header row A1:P1 if missing) and dedupe on normalized LinkedIn URL.
- Enrich surviving candidates via treg.companies.enrich:free / hunter.companies.enrich:free and treg.linkedin.user.profile:free + treg.linkedin.user.posts:free.
- Draft a 1-sentence non-pitchy Warm-up comment replying to their idea (blank only if not commentable).
- Draft a DM under 35 words, zero pitch, never mentioning "AI", with an operational A-or-B question tied directly to their 24–48h signal.

Write to "LinkedIn Queue" tab (A:P):
Date added | Name | Job title | Company | Website | Est. size / revenue | Location | LinkedIn URL | Signal type | Signal age | Signal summary | Signal URL | Warm-up comment | DM draft | Status | Notes
Set Status = "New", Notes = "", Date added = today (YYYY-MM-DD). Append via USER_ENTERED, re-read to confirm count, and report total added, breakdown by signal type, top 3 highest-intent leads, and $0.00 spend.`;

// ---- pure helpers ----

const STATUS_LOOKUP = new Map<string, LinkedInStatus>(
  LINKEDIN_STATUSES.map((s) => [s.toLowerCase(), s]),
);

function normalizeStatus(raw: string | undefined): LinkedInStatus {
  const key = String(raw ?? "").trim().toLowerCase();
  return STATUS_LOOKUP.get(key) ?? "New";
}

/**
 * Normalizes a LinkedIn URL by stripping protocol, `www.`, query params, hash, and trailing
 * slash, then lowercasing. Returns an empty string if invalid or not a linkedin.com URL.
 */
export function normalizeLinkedInUrl(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return "";
    const path = u.pathname.toLowerCase().replace(/\/+$/, "");
    if (!path || path === "/") return "";
    return `${host}${path}`;
  } catch {
    return "";
  }
}

export function parseLinkedInRows(values: string[][]): LinkedInQueueItem[] {
  if (!values.length) return [];
  const headerMap = mapHeader(values[0] ?? []);
  const col = (name: string) => headerMap.get(name);
  const read = (row: unknown[], name: string) => {
    const idx = col(name);
    return idx === undefined ? "" : String(row[idx] ?? "").trim();
  };

  const items: LinkedInQueueItem[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    if (!row.some((c) => String(c ?? "").trim() !== "")) continue;
    items.push({
      row: r + 1,
      date_added: read(row, "Date added"),
      name: read(row, "Name"),
      job_title: read(row, "Job title"),
      company: read(row, "Company"),
      website: read(row, "Website"),
      size_revenue: read(row, "Est. size / revenue"),
      location: read(row, "Location"),
      linkedin_url: read(row, "LinkedIn URL"),
      signal_type: read(row, "Signal type"),
      signal_age: read(row, "Signal age"),
      signal_summary: read(row, "Signal summary"),
      signal_url: read(row, "Signal URL"),
      warm_up_comment: read(row, "Warm-up comment"),
      dm_draft: read(row, "DM draft"),
      status: normalizeStatus(read(row, "Status")),
      notes: read(row, "Notes"),
    });
  }
  return items;
}

export function dedupeLinkedInInputs(
  existing: LinkedInQueueItem[],
  incoming: Partial<LinkedInQueueItem>[],
): LinkedInQueueItemInput[] {
  const seen = new Set<string>();
  for (const item of existing) {
    const norm = normalizeLinkedInUrl(item.linkedin_url);
    if (norm) seen.add(norm);
  }
  const today = new Date().toISOString().slice(0, 10);
  const out: LinkedInQueueItemInput[] = [];
  for (const raw of incoming) {
    const norm = normalizeLinkedInUrl(raw.linkedin_url ?? "");
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push({
      date_added: String(raw.date_added ?? "").trim() || today,
      name: String(raw.name ?? "").trim(),
      job_title: String(raw.job_title ?? "").trim(),
      company: String(raw.company ?? "").trim(),
      website: String(raw.website ?? "").trim(),
      size_revenue: String(raw.size_revenue ?? "").trim(),
      location: String(raw.location ?? "").trim(),
      linkedin_url: String(raw.linkedin_url ?? "").trim(),
      signal_type: String(raw.signal_type ?? "").trim(),
      signal_age: String(raw.signal_age ?? "").trim(),
      signal_summary: String(raw.signal_summary ?? "").trim(),
      signal_url: String(raw.signal_url ?? "").trim(),
      warm_up_comment: String(raw.warm_up_comment ?? "").trim(),
      dm_draft: String(raw.dm_draft ?? "").trim(),
      status: normalizeStatus(raw.status),
      notes: String(raw.notes ?? "").trim(),
    });
  }
  return out;
}

function itemToRow(item: LinkedInQueueItemInput): string[] {
  return [
    item.date_added,
    item.name,
    item.job_title,
    item.company,
    item.website,
    item.size_revenue,
    item.location,
    item.linkedin_url,
    item.signal_type,
    item.signal_age,
    item.signal_summary,
    item.signal_url,
    item.warm_up_comment,
    item.dm_draft,
    item.status,
    item.notes,
  ];
}

// ---- Google Sheets I/O ----

const CACHE_MS = 15_000;
let queueCache: { rows: LinkedInQueueItem[]; readAt: number } | null = null;

function invalidateCache() {
  queueCache = null;
}

export async function ensureLinkedInTab(): Promise<void> {
  const tabs = await allSheetTabs();
  if (tabs.some((t) => t.title === LINKEDIN_QUEUE_TAB)) return;

  const reply = await sheetsCall<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>(
    "POST",
    ":batchUpdate",
    {
      requests: [
        {
          addSheet: {
            properties: {
              title: LINKEDIN_QUEUE_TAB,
              gridProperties: {
                frozenRowCount: 1,
                columnCount: LINKEDIN_QUEUE_HEADERS.length,
              },
            },
          },
        },
      ],
    },
  );
  const sid = reply.replies[0].addSheet.properties.sheetId;
  await sheetsCall(
    "PUT",
    `/values/${encodeURIComponent(tabRange(LINKEDIN_QUEUE_TAB, "A1:P1"))}`,
    { values: [[...LINKEDIN_QUEUE_HEADERS]] },
    { valueInputOption: "RAW" },
  );
  await sheetsCall("POST", ":batchUpdate", {
    requests: [
      {
        repeatCell: {
          range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: LINKEDIN_QUEUE_HEADERS.length },
          cell: { userEnteredFormat: { textFormat: { bold: true } } },
          fields: "userEnteredFormat.textFormat.bold",
        },
      },
    ],
  });
}

async function readRawSheet(): Promise<string[][]> {
  const data = await sheetsCall<{ values?: unknown[][] }>(
    "GET",
    `/values/${encodeURIComponent(tabRange(LINKEDIN_QUEUE_TAB, "A1:P"))}`,
  );
  return (data.values ?? []).map((row) => row.map((c) => String(c ?? "")));
}

export async function listLinkedInQueue(opts: { force?: boolean } = {}): Promise<LinkedInQueueResponse> {
  if (!sheetsConfigured()) {
    return {
      configured: false,
      tab: LINKEDIN_QUEUE_TAB,
      rows: [],
      prompt: LINKEDIN_INTENT_PROMPT,
    };
  }
  if (!opts.force && queueCache && Date.now() - queueCache.readAt < CACHE_MS) {
    return {
      configured: true,
      tab: LINKEDIN_QUEUE_TAB,
      rows: queueCache.rows,
      prompt: LINKEDIN_INTENT_PROMPT,
    };
  }
  await ensureLinkedInTab();
  const rows = parseLinkedInRows(await readRawSheet());
  queueCache = { rows, readAt: Date.now() };
  return {
    configured: true,
    tab: LINKEDIN_QUEUE_TAB,
    rows,
    prompt: LINKEDIN_INTENT_PROMPT,
  };
}

export interface LinkedInRowPatch {
  status?: string;
  notes?: string;
  warm_up_comment?: string;
  dm_draft?: string;
}

const PATCH_COLUMN_MAP: Record<keyof LinkedInRowPatch, { header: string; field: keyof LinkedInQueueItem }> = {
  status: { header: "Status", field: "status" },
  notes: { header: "Notes", field: "notes" },
  warm_up_comment: { header: "Warm-up comment", field: "warm_up_comment" },
  dm_draft: { header: "DM draft", field: "dm_draft" },
};

export async function updateLinkedInRow(
  rowHint: number,
  linkedinUrl: string,
  patch: LinkedInRowPatch,
): Promise<LinkedInQueueItem> {
  if (patch.status !== undefined && !LINKEDIN_STATUSES.includes(patch.status as LinkedInStatus)) {
    throw new Error(`Invalid status "${patch.status}". Allowed: ${LINKEDIN_STATUSES.join(", ")}`);
  }

  const targetNorm = normalizeLinkedInUrl(linkedinUrl);
  await ensureLinkedInTab();
  const values = await readRawSheet();
  const headerMap = mapHeader(values[0] ?? []);
  const items = parseLinkedInRows(values);

  let current = items.find((item) => item.row === rowHint && (!targetNorm || normalizeLinkedInUrl(item.linkedin_url) === targetNorm));
  if (!current && targetNorm) {
    current = items.find((item) => normalizeLinkedInUrl(item.linkedin_url) === targetNorm);
  }
  if (!current) {
    throw new Error("LinkedIn queue row not found. Refresh the queue and try again.");
  }

  const updates: { range: string; values: string[][] }[] = [];
  const next: LinkedInQueueItem = { ...current };

  for (const key of Object.keys(PATCH_COLUMN_MAP) as (keyof LinkedInRowPatch)[]) {
    const val = patch[key];
    if (val === undefined) continue;
    const { header, field } = PATCH_COLUMN_MAP[key];
    const colIdx = headerMap.get(header);
    if (colIdx === undefined) throw new Error(`Column "${header}" not found on tab "${LINKEDIN_QUEUE_TAB}".`);
    const nextVal = String(val);
    if (String(current[field]) === nextVal) continue;
    updates.push({
      range: tabRange(LINKEDIN_QUEUE_TAB, `${colLetter(colIdx)}${current.row}`),
      values: [[nextVal]],
    });
    if (field === "status") next.status = nextVal as LinkedInStatus;
    else if (field === "notes") next.notes = nextVal;
    else if (field === "warm_up_comment") next.warm_up_comment = nextVal;
    else if (field === "dm_draft") next.dm_draft = nextVal;
  }

  if (updates.length > 0) {
    await sheetsCall("POST", "/values:batchUpdate", {
      valueInputOption: "USER_ENTERED",
      data: updates,
    });
  }

  invalidateCache();
  return next;
}

export async function appendLinkedInRows(
  items: Partial<LinkedInQueueItem>[],
): Promise<{ added: number; skipped: number }> {
  await ensureLinkedInTab();
  const existing = parseLinkedInRows(await readRawSheet());
  const deduped = dedupeLinkedInInputs(existing, items);
  const skipped = items.length - deduped.length;

  if (deduped.length > 0) {
    await sheetsCall(
      "POST",
      `/values/${encodeURIComponent(tabRange(LINKEDIN_QUEUE_TAB, "A:P"))}:append`,
      { values: deduped.map(itemToRow) },
      { valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS" },
    );
  }

  invalidateCache();
  return { added: deduped.length, skipped };
}
