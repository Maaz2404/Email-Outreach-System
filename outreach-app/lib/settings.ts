// App-wide settings kept in SQLite (Follow-up prompt, sending window, daily-run marker).
import { get, run } from "./db.ts";
import { parseHm } from "./schedule.ts";
import { DEFAULT_FOLLOWUP_PROMPT } from "./prompts.ts";

const DEFAULTS = {
  followup_prompt: DEFAULT_FOLLOWUP_PROMPT,
  followup_window_start: "13:00",
  followup_window_end: "22:00",
  /** Pakistan date of the last automatic daily Follow-up preparation. */
  followup_last_prepare: "",
  /** JSON array of reusable link snippets: [{ label, url }] */
  saved_links: "[]",
} as const;

export type SettingKey = keyof typeof DEFAULTS;

export function getSetting(key: SettingKey): string {
  return get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value ?? DEFAULTS[key];
}

export function setSetting(key: SettingKey, value: string): void {
  run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}

export interface FollowupSettings {
  prompt: string;
  windowStart: string;
  windowEnd: string;
}

export function followupSettings(): FollowupSettings {
  return { prompt: getSetting("followup_prompt"), windowStart: getSetting("followup_window_start"), windowEnd: getSetting("followup_window_end") };
}

/** Sending window in Pakistan-time minutes. */
export function followupWindow(): { startMin: number; endMin: number } {
  const s = followupSettings();
  return { startMin: parseHm(s.windowStart), endMin: parseHm(s.windowEnd) };
}

export function updateFollowupSettings(patch: Partial<FollowupSettings>): void {
  const next = { ...followupSettings(), ...patch };
  if (!next.prompt.trim()) throw new Error("The Follow-up prompt can't be empty");
  if (parseHm(next.windowEnd) <= parseHm(next.windowStart)) throw new Error("The sending window must end after it starts");
  setSetting("followup_prompt", next.prompt.trim());
  setSetting("followup_window_start", next.windowStart.trim());
  setSetting("followup_window_end", next.windowEnd.trim());
}

export interface SavedLink {
  label: string;
  url: string;
}

export function savedLinks(): SavedLink[] {
  try {
    const raw = JSON.parse(getSetting("saved_links") || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is SavedLink => typeof x?.label === "string" && typeof x?.url === "string" && Boolean(x.label.trim() && x.url.trim()));
  } catch {
    return [];
  }
}

export function setSavedLinks(links: SavedLink[]): SavedLink[] {
  const clean: SavedLink[] = [];
  for (const l of links) {
    const label = (l.label ?? "").trim();
    const url = (l.url ?? "").trim();
    if (!label && !url) continue;
    if (!label) throw new Error("Each saved link needs a label");
    if (!/^https?:\/\/\S+$/i.test(url)) throw new Error(`Invalid URL for "${label}" (must start with http:// or https://)`);
    clean.push({ label, url });
  }
  setSetting("saved_links", JSON.stringify(clean));
  return clean;
}
