"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useData } from "./api";

const LINKS = [
  ["/", "Leads"],
  ["/campaigns", "Campaigns"],
  ["/followups", "Follow-ups"],
  ["/replies", "Replies"],
  ["/stats", "Stats"],
  ["/mailboxes", "Mailboxes"],
  ["/suppression", "Suppression"],
] as const;

interface Health {
  sheets: { configured: boolean; serviceAccount: string | null; pendingWrites: { count: number; failing: number } };
  llm: string[];
  scheduler: { lastTick: string | null; lastError: string | null } | null;
  appSecret: boolean;
  mailboxErrors: { email: string; last_error: string }[];
  overDailyLimit?: { email: string; planned: number; limit: number; hardCap: number | null }[];
}

export default function Nav() {
  const path = usePathname();
  const { data: h } = useData<Health>("/api/health", 30_000);
  const problems: string[] = [];
  if (h) {
    if (!h.appSecret) problems.push("APP_SECRET is not set");
    if (!h.sheets.configured) problems.push("Google Sheets is not configured (SHEET_ID + service account)");
    if (h.sheets.pendingWrites.failing) problems.push(`${h.sheets.pendingWrites.failing} sheet update(s) failing; will keep retrying`);
    if (h.llm.length === 0) problems.push("No LLM provider key set");
    if (!h.scheduler) problems.push("Background scheduler is not running");
    else if (h.scheduler.lastError) problems.push(`Scheduler: ${h.scheduler.lastError}`);
    for (const m of h.mailboxErrors) problems.push(`${m.email}: ${m.last_error}`);
    for (const m of h.overDailyLimit ?? [])
      problems.push(`${m.email}: ${m.planned} emails sent or queued today, above its Daily limit of ${m.limit}` +
        (m.hardCap ? ` (anything past its Hard cap of ${m.hardCap} moves to tomorrow)` : `. They will still send (no Hard cap set)`));
  }
  return (
    <>
      <nav className="nav">
        <span className="brand">Outreach</span>
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "active" : ""}>
            {label}
          </Link>
        ))}
      </nav>
      {problems.length > 0 && (
        <div className="health">
          {problems.map((p) => (
            <div key={p}>⚠ {p}</div>
          ))}
        </div>
      )}
    </>
  );
}
