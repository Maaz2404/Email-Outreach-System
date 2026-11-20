import { all, get, run } from "./db.ts";
import { emailDomain, normalizeEmail } from "./leadIdentity.ts";

export interface SuppressionRow {
  id: number;
  value: string;
  type: "address" | "domain";
  reason: string;
  created_at: string;
}

export function isSuppressed(address: string): boolean {
  const a = normalizeEmail(address);
  return Boolean(get("SELECT 1 FROM suppression WHERE value = ? OR value = ?", a, emailDomain(a)));
}

export function addSuppression(value: string, reason: string): void {
  const v = value.trim().toLowerCase().replace(/^@/, "");
  if (!v) throw new Error("Empty value");
  run("INSERT OR IGNORE INTO suppression (value, type, reason) VALUES (?, ?, ?)", v, v.includes("@") ? "address" : "domain", reason);
  // nothing still waiting to go out may reach a suppressed address
  const like = v.includes("@") ? v : `%@${v}`;
  run(
    "UPDATE emails SET status = 'cancelled', last_error = 'suppressed' WHERE status IN ('draft','generating','confirmed','scheduled') AND to_addr LIKE ?",
    like,
  );
}

export function removeSuppression(id: number): void {
  run("DELETE FROM suppression WHERE id = ?", id);
}

export function listSuppression(): SuppressionRow[] {
  return all<SuppressionRow>("SELECT * FROM suppression ORDER BY created_at DESC");
}
