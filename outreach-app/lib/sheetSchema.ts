// Standard Lead list header (CLAUDE.md §3.2). Columns are always located by header name.
import { leadKey } from "./leadIdentity.ts";

export const STANDARD_HEADER = [
  "Organization", "Website", "Contact", "Job title", "LinkedIn (person)", "Email (person)",
  "Email status", "Headcount", "Location", "Company info", "Latest post", "Posted last 30d",
  "Problems / signals", "Personalisation notes", "Fit", "Fit reason", "Date added",
  "Personal hook / common ground", "LI request sent", "request_accepted", "replied_back",
  "email_sent", "followup_sent", "email_reply", "Sources",
] as const;

export const COL = {
  org: "Organization",
  website: "Website",
  contact: "Contact",
  title: "Job title",
  linkedin: "LinkedIn (person)",
  email: "Email (person)",
  emailStatus: "Email status",
  location: "Location",
  fit: "Fit",
  emailSent: "email_sent",
  followupSent: "followup_sent",
  emailReply: "email_reply",
} as const;

export const TRACKING_COLUMNS = [
  "LI request sent", "request_accepted", "replied_back", "email_sent", "followup_sent", "email_reply",
];

// Editable from the app. Everything else is research data, read-only here.
export const EDITABLE_COLUMNS = new Set<string>([...TRACKING_COLUMNS, COL.email, COL.linkedin]);

// Sheet fields handed to the LLM when drafting.
export const DRAFT_INPUT_COLUMNS = [
  "Organization", "Contact", "Job title", "Location", "Company info", "Latest post",
  "Problems / signals", "Personalisation notes", "Fit reason", "Personal hook / common ground",
];

export type HeaderMap = Map<string, number>;

export function mapHeader(headerRow: unknown[]): HeaderMap {
  const m: HeaderMap = new Map();
  headerRow.forEach((h, i) => {
    const name = String(h ?? "").trim();
    if (name && !m.has(name)) m.set(name, i);
  });
  return m;
}

export function colLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export interface Lead {
  row: number; // 1-based sheet row
  key: string;
  fields: Record<string, string>;
}

export function isChecked(v: string | undefined): boolean {
  return String(v ?? "").trim().toUpperCase() === "TRUE";
}

/** True when a tab uses the AI Startups schema instead of STANDARD_HEADER. */
export function isAiStartupsHeader(header: Iterable<string>): boolean {
  const set = header instanceof Set ? header : new Set(header);
  return !set.has(COL.org) && set.has("Company Name") && set.has("Work Email") && set.has("Founder Name");
}

export function trackingColumnsFor(headerMap: HeaderMap): string[] {
  if (isAiStartupsHeader(headerMap.keys())) {
    return headerMap.has("Status") ? [COL.emailSent, COL.followupSent, COL.emailReply] : [];
  }
  return TRACKING_COLUMNS;
}

/** Map canonical app field writes onto the actual sheet column names (no-op for standard tabs). */
export function mapWriteToSheet(
  headerMap: HeaderMap,
  updates: Record<string, string | boolean>,
): Record<string, string | boolean> {
  if (!isAiStartupsHeader(headerMap.keys())) return updates;
  const out: Record<string, string | boolean> = {};
  for (const [col, val] of Object.entries(updates)) {
    if (headerMap.has(col)) {
      out[col] = val;
    } else if (col === COL.email && headerMap.has("Work Email")) {
      out["Work Email"] = val;
    } else if (col === COL.linkedin && headerMap.has("Founder LinkedIn")) {
      out["Founder LinkedIn"] = val;
    } else if (headerMap.has("Status") && (col === COL.emailSent || col === COL.followupSent || col === COL.emailReply)) {
      const checked = val === true || String(val).toUpperCase() === "TRUE";
      if (col === COL.emailReply) out["Status"] = checked ? "Replied" : "Emailed";
      else if (col === COL.followupSent) out["Status"] = checked ? "Followed up" : "Emailed";
      else out["Status"] = checked ? "Emailed" : "Ready";
    } else {
      out[col] = val;
    }
  }
  return out;
}

function normalizeAiStartupsFields(fields: Record<string, string>): void {
  const get = (k: string) => (fields[k] ?? "").trim();
  fields[COL.org] = get("Company Name");
  fields[COL.website] = get("Domain");
  fields[COL.contact] = get("Founder Name");
  fields[COL.title] = get("Founder Role");
  fields[COL.linkedin] = get("Founder LinkedIn");
  fields[COL.email] = get("Work Email");
  const verified = get("Email Verified");
  fields[COL.emailStatus] = /^true$/i.test(verified) ? "Verified" : /^false$/i.test(verified) ? "Unverified" : verified;
  fields[COL.location] = get("Location (Geo)");
  fields["Date added"] = get("Date Added");
  fields["Problems / signals"] = get("Stage / Signal");
  fields["Personal hook / common ground"] = get("Outreach Hook");
  const infoParts = [
    get("Source") ? `Source: ${get("Source")}` : "",
    get("Remote Policy") ? `Remote: ${get("Remote Policy")}` : "",
  ].filter(Boolean);
  fields["Company info"] = infoParts.join(" · ");
  fields["Sources"] = get("Source URL");

  const badge = get("Relevance Badge");
  if (badge) {
    if (/top match|🔥/i.test(badge)) fields[COL.fit] = "Hot";
    else if (/strong fit|✅/i.test(badge)) fields[COL.fit] = "Warm";
    else if (/good fit|🟡/i.test(badge)) fields[COL.fit] = "Cold";
    fields["Fit reason"] = badge;
  }

  const status = get("Status").toLowerCase();
  const replied = /repli/.test(status);
  const followed = /follow/.test(status);
  const emailed = replied || followed || /email|sent/.test(status);
  fields[COL.emailSent] = emailed ? "TRUE" : "FALSE";
  fields[COL.followupSent] = followed ? "TRUE" : "FALSE";
  fields[COL.emailReply] = replied ? "TRUE" : "FALSE";
}

export function rowsToLeads(values: unknown[][]): { header: string[]; leads: Lead[] } {
  const header = (values[0] ?? []).map((h) => String(h ?? "").trim());
  const map = mapHeader(header);
  const aiStartups = isAiStartupsHeader(header);
  const wi = map.get(COL.website);
  const ci = map.get(COL.contact);
  const leads: Lead[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    if (!row.some((c) => String(c ?? "").trim() !== "")) continue;
    const fields: Record<string, string> = {};
    header.forEach((name, i) => {
      if (name) fields[name] = String(row[i] ?? "");
    });
    if (aiStartups) normalizeAiStartupsFields(fields);
    const website = aiStartups ? fields[COL.website] : wi === undefined ? "" : String(row[wi] ?? "");
    const contact = aiStartups ? fields[COL.contact] : ci === undefined ? "" : String(row[ci] ?? "");
    leads.push({ row: r + 1, key: leadKey(website, contact), fields });
  }
  return { header, leads };
}

export function tabRange(tab: string, range?: string): string {
  const quoted = `'${tab.replace(/'/g, "''")}'`;
  return range ? `${quoted}!${range}` : quoted;
}
