// ICP Presets + T3 Code / Agent Finder Runs (runs on Maaz's existing AI subscription + Monid MCP).
import { all, get, nowIso, run, type FinderRunRow, type IcpPresetRow } from "./db.ts";

const DEFAULT_PRESETS: Omit<IcpPresetRow, "id" | "created_at">[] = [
  {
    slug: "healthcare-clinics",
    name: "Private Healthcare Clinics",
    industry: "Private dental, dermatology, aesthetics/cosmetic, physiotherapy, chiropractic, private GP, mental health/therapy, optometry, IVF/fertility, allied health practices",
    locations: "Tier 1 GCC (UAE, Saudi Arabia, Qatar, Kuwait, Oman, Bahrain) & Tier 2 SEA (Singapore, Malaysia)",
    headcount_min: 5,
    headcount_max: 25,
    est_revenue: "$300K–$3M (AED 1M–10M UAE)",
    titles: "Founder, Owner, Clinic Director, Practice Owner, Medical Director, CEO, Practice Manager, Operations Manager",
    exclusions: "<5 staff or >25–30 staff; hospitals, public health bodies, large clinic chains/groups, pharma, medtech, health SaaS, veterinary clinics, non-clinical wellness; catch-all emails",
    offer: "Missed-call text-back (~60s) + instant sub-2-min WhatsApp, Instagram DM, and web lead-to-booking AI assistant (+ no-show reminders & dormant patient reactivation) framed strictly on revenue recovery & front-desk overload without touching clinical records",
    hot_signals: "Google Maps reviews complaining about slow replies or missed calls; WhatsApp/booking buttons on site; active hiring for receptionists or patient coordinators; recent clinic expansion; LinkedIn activity in last 30–90d",
    target_tab: "Healthcare Clinics",
  },
  {
    slug: "specialty-fnb-wholesalers",
    name: "Specialty F&B Wholesalers",
    industry: "Specialty food & beverage brands with wholesale/trade accounts, gourmet/fine-food wholesalers, regional F&B distributors supplying cafes, restaurants, hotels, delis, independent grocers",
    locations: "Tier 1 GCC (UAE, Saudi Arabia, Qatar, Kuwait, Oman, Bahrain) & Tier 2 SEA (Singapore, Malaysia)",
    headcount_min: 5,
    headcount_max: 25,
    est_revenue: "$300K–$3M (AED 1M–10M UAE)",
    titles: "Founder, Co-founder, Owner, CEO, Managing Director, Head of Wholesale, Head of Trade Sales, Operations Lead",
    exclusions: "<5 staff (solo/hobby) or >25–30 staff/enterprise; national/multinational distributors (Sysco, US Foods, Bidfood, Brakes, UNFI, KeHE); pure DTC/retail with no wholesale channel; marketplaces or software platforms; catch-all emails",
    offer: "AI order-intake workflow reading messy plain-language WhatsApp messages, voice notes, and trade emails (orders@/sales@) and pushing clean formatted orders straight into spreadsheet/ERP without manual typing (+ overdue reorder nudges & catalog/stock FAQ automation)",
    hot_signals: "Wholesale/trade page showing WhatsApp or orders@/sales@ email ordering; hiring for order-desk/trade-sales/customer-service staff; recent stockist or distribution expansion; founder LinkedIn activity in last 30–90d",
    target_tab: "Specialty F&B Wholesalers",
  },
];

function ensureDefaultPresets(): void {
  const count = get<{ n: number }>("SELECT COUNT(*) AS n FROM icp_presets")?.n ?? 0;
  if (count > 0) return;
  for (const p of DEFAULT_PRESETS) {
    run(
      `INSERT OR IGNORE INTO icp_presets (slug, name, industry, locations, headcount_min, headcount_max, est_revenue, titles, exclusions, offer, hot_signals, target_tab)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.slug, p.name, p.industry, p.locations, p.headcount_min, p.headcount_max, p.est_revenue,
      p.titles, p.exclusions, p.offer, p.hot_signals, p.target_tab,
    );
  }
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || `icp-${Date.now()}`;
}

export interface PresetInput {
  name?: string;
  industry?: string;
  locations?: string;
  headcount_min?: number;
  headcount_max?: number;
  est_revenue?: string;
  titles?: string;
  exclusions?: string;
  offer?: string;
  hot_signals?: string;
  target_tab?: string;
}

export function listPresets(): IcpPresetRow[] {
  ensureDefaultPresets();
  return all<IcpPresetRow>("SELECT * FROM icp_presets ORDER BY id");
}

export function getPreset(id: number): IcpPresetRow | undefined {
  ensureDefaultPresets();
  return get<IcpPresetRow>("SELECT * FROM icp_presets WHERE id = ?", id);
}

export function createPreset(i: PresetInput): IcpPresetRow {
  ensureDefaultPresets();
  const name = (i.name ?? "").trim();
  if (!name) throw new Error("Preset name is required");
  const target_tab = (i.target_tab ?? "").trim() || name;
  const hMin = Math.max(1, Math.trunc(Number(i.headcount_min ?? 5) || 5));
  const hMax = Math.max(hMin, Math.trunc(Number(i.headcount_max ?? 25) || 25));
  let slug = slugify(name);
  if (get("SELECT 1 FROM icp_presets WHERE slug = ?", slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  const id = run(
    `INSERT INTO icp_presets (slug, name, industry, locations, headcount_min, headcount_max, est_revenue, titles, exclusions, offer, hot_signals, target_tab)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    slug, name, (i.industry ?? "").trim(), (i.locations ?? "").trim(), hMin, hMax, (i.est_revenue ?? "").trim(),
    (i.titles ?? "").trim(), (i.exclusions ?? "").trim(), (i.offer ?? "").trim(), (i.hot_signals ?? "").trim(), target_tab,
  ).lastInsertRowid;
  return getPreset(id)!;
}

export function updatePreset(id: number, i: PresetInput): IcpPresetRow {
  const cur = getPreset(id);
  if (!cur) throw new Error("Preset not found");
  const name = i.name === undefined ? cur.name : i.name.trim();
  if (!name) throw new Error("Preset name is required");
  const hMin = i.headcount_min === undefined ? cur.headcount_min : Math.max(1, Math.trunc(Number(i.headcount_min) || 1));
  const hMax = i.headcount_max === undefined ? cur.headcount_max : Math.max(hMin, Math.trunc(Number(i.headcount_max) || hMin));
  run(
    `UPDATE icp_presets SET name=?, industry=?, locations=?, headcount_min=?, headcount_max=?, est_revenue=?, titles=?, exclusions=?, offer=?, hot_signals=?, target_tab=? WHERE id=?`,
    name,
    i.industry === undefined ? cur.industry : i.industry.trim(),
    i.locations === undefined ? cur.locations : i.locations.trim(),
    hMin,
    hMax,
    i.est_revenue === undefined ? cur.est_revenue : i.est_revenue.trim(),
    i.titles === undefined ? cur.titles : i.titles.trim(),
    i.exclusions === undefined ? cur.exclusions : i.exclusions.trim(),
    i.offer === undefined ? cur.offer : i.offer.trim(),
    i.hot_signals === undefined ? cur.hot_signals : i.hot_signals.trim(),
    i.target_tab === undefined ? cur.target_tab : i.target_tab.trim() || cur.target_tab,
    id,
  );
  return getPreset(id)!;
}

export function deletePreset(id: number): void {
  run("DELETE FROM icp_presets WHERE id = ?", id);
}

/** Build a ready-to-run T3 Code / lead-router prompt for a preset + run parameters. */
export function buildFinderPrompt(
  p: IcpPresetRow,
  opts: { batchSize?: number; budgetMode?: "free" | "subpenny"; extraNotes?: string; runId?: number } = {},
): string {
  const n = Math.max(1, Math.trunc(Number(opts.batchSize ?? 15) || 15));
  const budget = opts.budgetMode === "subpenny"
    ? "Exhaust BOTH Treg :free daily pools (resets 00:00 UTC) and Monid $0.00 free endpoints fully first, then pre-approved for small paid overflow (Apify initial mass scrape, Treg paid overflow without :free capped via max_cost_usd, or sub-penny Monid calls) on qualified Hot/Warm leads."
    : "Strictly $0.00 FREE pools only — combine BOTH Treg :free daily endpoints and Monid $0.00 endpoints fully first (ask before any paid Apify/overflow call).";

  const lines = [
    `Run lead-router to find ${n} signal-verified leads for preset "${p.name}" and save them to the existing "${p.target_tab}" tab in Lead Engine (A:Y format, dedupe across all tabs first).`,
    opts.runId ? `Finder Run ID: #${opts.runId} (mark done via PATCH /api/finder/runs/${opts.runId} when finished).` : "",
    "",
    `ICP Filters:`,
    `- Industry / Keywords: ${p.industry}`,
    `- Locations: ${p.locations}`,
    `- Headcount: ${p.headcount_min}–${p.headcount_max} employees (hard-exclude <${p.headcount_min} and >${p.headcount_max + 5})`,
    p.est_revenue ? `- Est. Revenue: ${p.est_revenue}` : "",
    p.titles ? `- Decision-Maker Titles: ${p.titles}` : "",
    p.exclusions ? `- Hard Exclusions: ${p.exclusions}` : "",
    p.offer ? `- Core Offer / Angle: ${p.offer}` : "",
    p.hot_signals ? `- Hot Signals to Prioritize: ${p.hot_signals}` : "",
    opts.extraNotes?.trim() ? `- Extra Focus for This Run: ${opts.extraNotes.trim()}` : "",
    "",
    `3-Stage Funnel & Tooling (Combine Treg :free + Monid $0.00 Daily Pools):`,
    `1. Mass Initial List: Start by pulling a broad candidate list via Apify (Google Maps / directory scraper) or bulk search (treg.google.serp.maps:free, treg.companies.search:free, Monid apollo /mixed_people/api_search).`,
    `2. Qualify & Discard First: Enforce headcount/revenue/geo/exclusions via $0.00 endpoints (treg.companies.enrich:free, hunter.companies.enrich:free, treg.people.search:free, treg.people.enrich:free, parallel.people.search:free, crawl4ai.web.extract.structured:free, treg.web.extract:free, Monid tinyfish /free/fetch) and DISCARD irrelevant rows before spending nourishment calls.`,
    `3. Nourish Qualified Leads Only:`,
    `   - LinkedIn (endpoint FIRST, before preview/Chrome browser): treg.linkedin.user.profile:free, treg.linkedin.user.posts:free, treg.linkedin.company.profile:free, treg.linkedin.company.posts:free + Monid sft /free/linkedin/*. Only fall back to preview browser if endpoints miss or daily free pools run out.`,
    `   - Buying signals & hooks ($0.00): treg.google.maps.reviews:free, crawl4ai.trustpilot.business.reviews:free, treg.meta-ads.library.advertiser:free, treg.meta-ads.library.search:free, scrapecreators.v1-google-company-ads:free, treg.instagram.user.profile:free & posts:free (+ Monid sft /free/instagram/*), hirebase.companies.jobs:free, anyapi.linkedin.search.jobs:free, treg.google.serp.news:free, treg.web.search.news:free, and treg.youtube.search.videos:free / treg.x.user.posts:free / treg.reddit.search.posts:free for Column R.`,
    `   - Email find, SMTP verify & catch-all resolution ($0.00): treg.people.email.find:free, blitzapi.people.email.find:free, thecompaniesapi.companies.email_pattern:free + Monid sft /free/people/enrich → verify via treg.people.email.verify:free, tomba.people.email.verify:free (50/day), millionverifier.people.email.verify:free → resolve catch-alls via filtrat.people.email.verify.resolve_catchall:free.`,
    "",
    `Execution & Hygiene Rules:`,
    `- Spend policy: ${budget}`,
    `- Direct decision-maker work email first; resolve catch-alls via filtrat.people.email.verify.resolve_catchall:free and NEVER include unresolved catch-all addresses. If only a generic inbox exists, flag as "Generic business inbox" and cap Fit at Warm (never Hot).`,
    `- Confirm an active LinkedIn /in/ profile (cross-check against website to drop fake/copycat profiles) and fill column R ("Personal hook / common ground") on every row.`,
  ];
  return lines.filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== "")).join("\n").trim();
}

export function listFinderRuns(): FinderRunRow[] {
  return all<FinderRunRow>("SELECT * FROM finder_runs ORDER BY id DESC LIMIT 40");
}

export function createFinderRun(input: {
  presetId: number;
  batchSize?: number;
  budgetMode?: "free" | "subpenny";
  extraNotes?: string;
}): FinderRunRow {
  const preset = getPreset(input.presetId);
  if (!preset) throw new Error("ICP preset not found");
  const batchSize = Math.max(1, Math.trunc(Number(input.batchSize ?? 15) || 15));
  const budgetMode: "free" | "subpenny" = input.budgetMode === "subpenny" ? "subpenny" : "free";
  const extraNotes = (input.extraNotes ?? "").trim();
  const id = run(
    `INSERT INTO finder_runs (preset_id, preset_name, target_tab, batch_size, budget_mode, extra_notes, prompt, status)
     VALUES (?, ?, ?, ?, ?, ?, '', 'queued')`,
    preset.id, preset.name, preset.target_tab, batchSize, budgetMode, extraNotes,
  ).lastInsertRowid;
  const prompt = buildFinderPrompt(preset, { batchSize, budgetMode, extraNotes, runId: id });
  run("UPDATE finder_runs SET prompt = ? WHERE id = ?", prompt, id);
  return get<FinderRunRow>("SELECT * FROM finder_runs WHERE id = ?", id)!;
}

export function updateFinderRun(
  id: number,
  patch: { status?: FinderRunRow["status"]; summary?: string; hot_count?: number; warm_count?: number; spend_usd?: number },
): FinderRunRow {
  const cur = get<FinderRunRow>("SELECT * FROM finder_runs WHERE id = ?", id);
  if (!cur) throw new Error("Finder run not found");
  const status = patch.status ?? cur.status;
  if (!["queued", "running", "done", "cancelled"].includes(status)) throw new Error("Invalid run status");
  const completedAt = status === "done" && !cur.completed_at ? nowIso() : cur.completed_at;
  run(
    `UPDATE finder_runs SET status=?, summary=?, hot_count=?, warm_count=?, spend_usd=?, completed_at=? WHERE id=?`,
    status,
    patch.summary === undefined ? cur.summary : patch.summary,
    patch.hot_count === undefined ? cur.hot_count : Math.max(0, Math.trunc(Number(patch.hot_count) || 0)),
    patch.warm_count === undefined ? cur.warm_count : Math.max(0, Math.trunc(Number(patch.warm_count) || 0)),
    patch.spend_usd === undefined ? cur.spend_usd : Math.max(0, Number(patch.spend_usd) || 0),
    completedAt,
    id,
  );
  return get<FinderRunRow>("SELECT * FROM finder_runs WHERE id = ?", id)!;
}

export function deleteFinderRun(id: number): void {
  run("DELETE FROM finder_runs WHERE id = ?", id);
}
