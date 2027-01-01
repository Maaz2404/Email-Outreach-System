"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useData } from "./api";
import { Icon, type IconName } from "./icons";
import { Popover } from "./ui";

interface Health {
  sheets: { configured: boolean; serviceAccount: string | null; pendingWrites: { count: number; failing: number } };
  llm: string[];
  scheduler: { lastTick: string | null; lastError: string | null } | null;
  appSecret: boolean;
  mailboxErrors: { email: string; last_error: string }[];
  overDailyLimit?: { email: string; planned: number; limit: number; hardCap: number | null }[];
  counts?: { drafts: number; followups: number; replies: number };
}

type Link_ = { href: string; label: string; icon: IconName; count?: keyof NonNullable<Health["counts"]> };
const GROUPS: { title?: string; links: Link_[] }[] = [
  { links: [{ href: "/", label: "Overview", icon: "home" }] },
  { title: "Workflow", links: [
    { href: "/finder", label: "Find leads", icon: "sparkle" },
    { href: "/linkedin", label: "LinkedIn Queue", icon: "linkedin" },
    { href: "/leads", label: "Leads", icon: "users" },
    { href: "/campaigns", label: "Campaigns", icon: "send", count: "drafts" },
    { href: "/followups", label: "Follow-ups", icon: "repeat", count: "followups" },
    { href: "/replies", label: "Replies", icon: "inbox", count: "replies" },
  ] },
  { title: "Insights", links: [{ href: "/stats", label: "Stats", icon: "chart" }] },
  { title: "Settings", links: [
    { href: "/mailboxes", label: "Mailboxes", icon: "mail" },
    { href: "/suppression", label: "Suppression", icon: "shield" },
  ] },
];

type Problem = { text: string; tone: "warn" | "bad"; href?: string };

function problemsOf(h: Health | null): Problem[] {
  if (!h) return [];
  const p: Problem[] = [];
  if (!h.appSecret) p.push({ tone: "bad", text: "APP_SECRET is not set" });
  if (!h.sheets.configured) p.push({ tone: "bad", text: "Google Sheets is not configured (SHEET_ID + service account)" });
  if (h.sheets.pendingWrites.failing) p.push({ tone: "warn", text: `${h.sheets.pendingWrites.failing} sheet update(s) failing; retrying automatically` });
  if (h.llm.length === 0) p.push({ tone: "bad", text: "No LLM provider key set" });
  if (!h.scheduler) p.push({ tone: "bad", text: "Background scheduler is not running" });
  else if (h.scheduler.lastError) p.push({ tone: "warn", text: `Scheduler: ${h.scheduler.lastError}` });
  for (const m of h.mailboxErrors) p.push({ tone: "bad", text: `${m.email}: ${m.last_error}`, href: "/mailboxes" });
  return p;
}

export default function Nav() {
  const path = usePathname();
  const { data: h } = useData<Health>("/api/health", 30_000);
  const [open, setOpen] = useState(false);
  const [healthEl, setHealthEl] = useState<HTMLElement | null>(null);
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const t = document.documentElement.dataset.theme as "light" | "dark" | undefined;
    setTheme(t ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    setTheme(next);
  }

  const problems = problemsOf(h);
  const over = h?.overDailyLimit ?? [];
  const worst = problems.some((p) => p.tone === "bad") ? "bad" : problems.length || over.length ? "warn" : "";
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  const brand = (
    <Link href="/" className="brand">
      <span className="brand-mark"><Icon name="bolt" size={16} /></span>
      <span>Outreach<span className="brand-sub">Lead → reply, end to end</span></span>
    </Link>
  );

  return (
    <>
      <div className="topbar">
        <button className="btn ghost icon-only" aria-label="Open menu" onClick={() => setOpen(true)}><Icon name="menu" /></button>
        {brand}
      </div>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <nav className={`sidebar ${open ? "open" : ""}`} aria-label="Main">
        {brand}
        {GROUPS.map((g, i) => (
          <div key={i}>
            {g.title && <div className="nav-group">{g.title}</div>}
            {g.links.map((l) => {
              const n = l.count ? h?.counts?.[l.count] ?? 0 : 0;
              return (
                <Link key={l.href} href={l.href} className={`nav-link ${isActive(l.href) ? "active" : ""}`} aria-current={isActive(l.href) ? "page" : undefined}>
                  <Icon name={l.icon} />{l.label}
                  {n > 0 && <span className={`count ${l.count === "replies" ? "hot" : ""}`} title={`${n} waiting`}>{n}</span>}
                </Link>
              );
            })}
          </div>
        ))}
        <div className="sidebar-foot">
          <button className="health-chip" onClick={(e) => setHealthEl(healthEl ? null : e.currentTarget)} aria-haspopup="dialog">
            <span className={`health-dot ${worst}`} />
            {!h ? "Checking…" : problems.length + over.length === 0 ? "All systems normal" : `${problems.length + over.length} issue${problems.length + over.length === 1 ? "" : "s"}`}
          </button>
          <button className="btn ghost icon-only" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title="Toggle theme">
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>
      </nav>
      {healthEl && (
        <Popover anchor={healthEl} onClose={() => setHealthEl(null)}>
          <div className="health-list">
            {problems.length + over.length === 0 && <div className="item"><Icon name="check" style={{ color: "var(--good)", flex: "none", marginTop: 2 }} /> Sheets, LLM, scheduler and mailboxes are all fine.</div>}
            {over.map((m) => (
              <div key={m.email} className="item"><Icon name="alert" style={{ color: "var(--warn)", flex: "none", marginTop: 2 }} />
                <span><strong>{m.email}</strong>: {m.planned} sent or queued today, above its Daily limit of {m.limit}. {m.hardCap ? `Anything past its Hard cap of ${m.hardCap} moves to tomorrow.` : "They will still send (no Hard cap)."}</span></div>
            ))}
            {problems.map((p) => (
              <div key={p.text} className="item"><Icon name="alert" style={{ color: p.tone === "bad" ? "var(--bad)" : "var(--warn)", flex: "none", marginTop: 2 }} />
                <span>{p.href ? <Link href={p.href} onClick={() => setHealthEl(null)}>{p.text}</Link> : p.text}</span></div>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

/** Loud warnings on every page: a Mailbox over its Daily limit today, and anything that blocks sending. */
export function HealthBanner() {
  const { data: h } = useData<Health>("/api/health", 30_000);
  const blocking = problemsOf(h).filter((p) => p.tone === "bad" && !p.href);
  const over = h?.overDailyLimit ?? [];
  if (!blocking.length && !over.length) return null;
  return (
    <div className="banner">
      {over.map((m) => (
        <div key={m.email} className="callout warn">
          <Icon name="alert" size={16} className="callout-icon" />
          <div className="grow"><strong>{m.email}</strong> has {m.planned} emails sent or queued today, above its Daily limit of {m.limit}.{" "}
            {m.hardCap ? `Anything past its Hard cap of ${m.hardCap} moves to tomorrow.` : <>They will still send. <Link href="/mailboxes">Set a Hard cap</Link> to hold extras back.</>}</div>
        </div>
      ))}
      {blocking.map((p) => (
        <div key={p.text} className="callout bad"><Icon name="alert" size={16} className="callout-icon" /><div className="grow">{p.text}</div></div>
      ))}
    </div>
  );
}
