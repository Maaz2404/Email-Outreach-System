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

export function rowsToLeads(values: unknown[][]): { header: string[]; leads: Lead[] } {
  const header = (values[0] ?? []).map((h) => String(h ?? "").trim());
  const map = mapHeader(header);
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
    const website = wi === undefined ? "" : String(row[wi] ?? "");
    const contact = ci === undefined ? "" : String(row[ci] ?? "");
    leads.push({ row: r + 1, key: leadKey(website, contact), fields });
  }
  return { header, leads };
}

export function tabRange(tab: string, range?: string): string {
  const quoted = `'${tab.replace(/'/g, "''")}'`;
  return range ? `${quoted}!${range}` : quoted;
}
