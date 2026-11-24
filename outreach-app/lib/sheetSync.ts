// Durable outbox for tracking-field writes, so a Sheets outage never loses a tick.
import { all, run } from "./db.ts";
import { writeLeadFields, type CellValue } from "./sheets.ts";

interface PendingWrite {
  id: number;
  lead_tab: string;
  lead_key: string;
  lead_row: number | null;
  updates: string;
  attempts: number;
}

export function queueLeadUpdate(tab: string, key: string, row: number | null, updates: Record<string, CellValue>): void {
  run("INSERT INTO sheet_writes (lead_tab, lead_key, lead_row, updates) VALUES (?, ?, ?, ?)", tab, key, row, JSON.stringify(updates));
  void flushSheetWrites();
}

let flushing = false;

export async function flushSheetWrites(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    for (const w of all<PendingWrite>("SELECT * FROM sheet_writes WHERE attempts < 20 ORDER BY id LIMIT 30")) {
      try {
        const row = await writeLeadFields(w.lead_tab, w.lead_key, w.lead_row, JSON.parse(w.updates));
        run("DELETE FROM sheet_writes WHERE id = ?", w.id);
        run("UPDATE emails SET lead_row = ? WHERE lead_tab = ? AND lead_key = ?", row, w.lead_tab, w.lead_key);
      } catch (e) {
        // the Lead was deleted from the sheet: nothing left to tick
        if (/^Lead .* not found on tab/.test((e as Error).message)) { run("DELETE FROM sheet_writes WHERE id = ?", w.id); continue; }
        run("UPDATE sheet_writes SET attempts = attempts + 1, last_error = ? WHERE id = ?", (e as Error).message, w.id);
      }
    }
  } finally {
    flushing = false;
  }
}

export function pendingSheetWrites(): { count: number; failing: number } {
  const rows = all<{ attempts: number }>("SELECT attempts FROM sheet_writes");
  return { count: rows.length, failing: rows.filter((r) => r.attempts > 0).length };
}
