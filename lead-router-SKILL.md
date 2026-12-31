---
name: "lead-router"
description: "Orchestrates lead research & outreach-prep runs for Maaz's active ICPs (Healthcare Clinics & Specialty F&B Wholesalers in GCC/SEA), enforcing seasonal geo gates, strict 5-25 staff filters, a 3-stage funnel (mass scrape → qualify/discard → nourish), combined Treg :free + Monid free-first tooling, and mandatory Personal hook / common ground."
---

# Lead Router (orchestrator)

Classify the prompt into intents, run the minimum set of steps in pipeline order, and report once. Never ask Maaz which skill to use. Steps are implemented in `lead-research` (FIND, ENRICH, VERIFY, SCORE) and `lead-sheet` (ICPs and Google Sheets I/O). Load them when needed.

## Active Operating Window & ICP Guardrails (Dec 18, 2026 – Jan 4, 2027)
- **Goal:** Land Maaz's first paid AI workflow automation client ($750–$2,500) fast, backed by his live production AI WhatsApp plain-language ordering assistant and sub-2-minute inquiry-to-booking AI system.
- **Seasonal geography gate:** Western markets (US, UK, Canada, Australia, New Zealand) are **PAUSED Dec 18, 2026 – Jan 4, 2027** (queue Western leads until Jan 5, 2027). Exclusively source:
  - **Tier 1 GCC:** UAE, Saudi Arabia, Qatar, Kuwait, Oman, Bahrain.
  - **Tier 2 SEA:** Singapore, Malaysia.
- **Strict size & revenue band (both ICPs):** **5–25 employees** (sweet spot 8–20), estimated revenue **$300K–$3M** (~AED 1M–10M in UAE). Hard-exclude `<5` staff (micro/solo) and `>25–30` staff / enterprise chains. Every lead must be founder- or owner-led and reachable on both email and LinkedIn.
- **Active ICP 1 — `Healthcare Clinics`** (tab: `Healthcare Clinics`): Dental, dermatology, aesthetics/cosmetic, physiotherapy, chiropractic, private GP, mental health/therapy, optometry, IVF/fertility, allied health. Titles: Founder, Owner, Clinic Director, Practice Owner, Medical Director, CEO, Practice Manager, Operations Manager. Hard-exclude hospitals, public health, large clinic chains/groups, pharma, medtech, health SaaS, vet clinics, non-clinical wellness. Offer: ~60s missed-call text-back + sub-2-min WhatsApp/IG DM/web lead-to-booking AI (+ no-show reminders & dormant reactivation) framed strictly on revenue recovery & front-desk overload (never touching clinical records).
- **Active ICP 2 — `Specialty F&B Wholesalers`** (tab: `Specialty F&B Wholesalers`): Specialty F&B brands with wholesale/trade accounts, gourmet/fine-food wholesalers, regional F&B distributors supplying cafes, restaurants, hotels, delis, independent grocers. Titles: Founder, Co-founder, Owner, CEO, Managing Director, Head of Wholesale/Trade Sales, Operations Lead. Hard-exclude national/multinational distributors (Sysco, US Foods, Bidfood, Brakes, UNFI, KeHE), pure DTC/retail with no wholesale channel, marketplaces/software platforms, solo hobby producers. Offer: AI order-intake workflow parsing messy WhatsApp messages, voice notes, and `orders@`/`sales@` emails straight into spreadsheet/ERP (+ overdue reorder nudges & catalog/stock FAQ automation).

## Step 1: Detect
Extract: ICP named or implied (`Healthcare Clinics` or `Specialty F&B Wholesalers` by default); inputs given (company names, websites, person names, LinkedIn URLs, emails, pasted rows, a sheet tab); quantity (tight signal-verified micro-lists: default 10–15, max 20); constraints (enforce seasonal GCC/SEA geo + 5–25 staff unless Maaz explicitly overrides); verbs (find / research / enrich / verify / score / save / edit ICP / draft outreach).

## Step 2: Route
| Prompt shape | Run |
|---|---|
| ICP create/edit/list, or ICP referenced that does not exist | `lead-sheet` (ICP mode), then continue original request |
| 'N leads for <ICP>' / build a micro-list / find prospects | Full pipeline: `lead-research` FIND → ENRICH → VERIFY → SCORE, then `lead-sheet` WRITE |
| Company names/URLs only, wants people | FIND (decision-maker part) → ENRICH → VERIFY → SCORE |
| Person or LinkedIn URL, wants research | ENRICH → VERIFY → SCORE |
| 'verify/find email for ...' | VERIFY only |
| 'score / rescore ...' | SCORE only (load records from sheet if referenced) |
| 'what is <person> posting' / 'personalisation for ...' | ENRICH (posts + personalisation only) |
| 'Fill gaps / refresh <tab>' | Read tab, per row run only steps for empty or `Not checked` fields, SCORE, update rows in place |
| Pasted leads + 'save' | SCORE if fit missing, then WRITE |
| Draft outreach for leads | Follow Outreach Rules below (never send automatically unless asked) |
| 'run queued finder' / queued `/finder` run | Check `finder_runs` (via `/api/finder/runs` or local/Azure DB) for `status='queued'`, execute its prompt via FIND → ENRICH → VERIFY → SCORE → WRITE, then mark it `done` with Hot/Warm counts & spend |
| Ambiguous one-liner ('leads?') | Ask ONE question: which ICP (`Healthcare Clinics` or `Specialty F&B Wholesalers`) + how many (default 10–15) |

### Core Rules
- **3-stage funnel (Mass Scrape → Qualify & Discard → Nourish):**
  1. **Mass Initial List:** Start by pulling a broad raw candidate list using Apify (e.g., Google Maps / directory scrapers) or another bulk search/scrape tool.
  2. **Qualify & Discard First:** Before spending nourishment calls, run fast free qualification (`treg.companies.enrich:free`, `hunter.companies.enrich:free`, `treg.companies.search:free`, `treg.google.serp.maps:free`, `crawl4ai.web.extract.structured:free`, `treg.web.extract:free`, `treg.web.crawl:free`, Monid `apollo /mixed_people/api_search`, `tinyfish /free/fetch`) to enforce hard filters (5–25 staff, $300K–$3M revenue, geo gate, founder/owner-led, no excluded chains). **Immediately discard irrelevant rows.**
  3. **Nourish Qualified Leads Only:** Run full signal mining, LinkedIn activity, personal hooks, and email finding/SMTP verification only on surviving qualified leads, combining **both** Treg `:free` and Monid `$0.00` daily pools to maximize daily throughput.
- **LinkedIn endpoint-first:** Use Treg (`treg.linkedin.user.profile:free`, `treg.linkedin.user.posts:free`, `treg.linkedin.company.profile:free`, `treg.linkedin.company.posts:free`) and Monid (`sft /free/linkedin/*`) endpoints **before** opening the `preview_*` / Chrome browser. Fall back to browser reading only if endpoints miss or daily free quota is exhausted.
- **Email & catch-all policy:** Find and SMTP-verify a direct decision-maker work email first. If a domain returns catch-all, run `filtrat.people.email.verify.resolve_catchall:free` ($0.00, 30/day) to resolve it; **reject/blank any unresolved catch-all address**. If only a generic business/trade inbox (`orders@`, `sales@`, `info@`) exists, explicitly flag it as `Generic business inbox` and **never score the row as Hot** (max Warm).
- **Mandatory Personal hook / common ground (column R on A:Y standard tabs):** Every lead row MUST have `Personal hook / common ground` filled before the run is reported done (never leave blank, never ask). Cite `<fact> (<source>, <date>)`; prefix unconfirmed items `Weak/unverified:`; end with `Common ground: <link to Maaz>` or `Common ground: none found`. No sensitive/private content.
- **Sheet headers:** Always read the tab's header row first (`A1:Y1`) and map columns by header name (standard tabs are A–Y with tracking checkboxes `FALSE` in S–X and `Sources` in Y).
- **Always SCORE** after anything that changes lead data. Skip steps whose output is already present and fresh.
- **Add WRITE** at the end whenever new lead rows were produced and the ICP/tab is known, unless Maaz said not to save.

### Outreach Rules (when drafting is requested)
- **LinkedIn first:** Blank connection request → only after acceptance, send **one** under-35-word, zero-pitch operational A-or-B question that **never mentions "AI"**.
- **Cold email:** Strictly plain-text Email 1 **under 55 words, zero links** (never include `maazahmad.tech` until the prospect replies), anchored to the single ICP-specific workflow leak, followed by two brief follow-ups on **Day 3** and **Day 7**.

## Spend Policy (Combined Treg `:free` + Monid Free-First Strategy)
Exhaust **both** Treg `:free` (resets 00:00 UTC; append `:free` to `endpoint_id`) and Monid `$0.00` daily pools in tandem to maximize daily lead nourishment at `$0.00`. Use small paid tiers whenever Maaz instructs or approves them.

1. **Combined Free Tier (`$0.00` — use both pools fully every day, no approval needed):**
   - **Stage 2 — Fast Qualification & Enrichment (5–25 staff, revenue, website checks):**
     - **Treg `:free`:** `treg.companies.search:free` (30/day), `treg.companies.enrich:free` (30/day, 36 providers), `hunter.companies.enrich:free` (30/day — headcount, revenue, tech), `treg.people.search:free` (30/day, 27 providers), `treg.people.enrich:free` (30/day, 38 providers), `parallel.people.search:free` (30/day semantic founder search), `treg.google.serp.maps:free` (30/day), `crawl4ai.web.extract.structured:free` (30/day — JSON/contact extraction), `treg.web.extract:free` (30/day), `treg.web.crawl:free` (30/day).
     - **Monid `$0.00`:** `apollo /mixed_people/api_search` (unmetered free — search decision-makers by title/seniority/company/geo), `tinyfish /free/search` (500/hr), `tinyfish /free/fetch` (up to 10 URLs/call, 1,000 URLs/day), `sft /free/people/search-by-description` (30/day).
   - **Stage 3 — LinkedIn (Endpoint first, before `preview_*` / Chrome browser):**
     - **Treg `:free`:** `treg.linkedin.user.profile:free` (30/day), `treg.linkedin.user.posts:free` (200/day social pool), `treg.linkedin.company.profile:free` (social pool), `treg.linkedin.company.posts:free` (social pool).
     - **Monid `$0.00`:** `sft /free/linkedin/search` (30/day), `sft /free/linkedin/enrich` (30/day).
     - Fallback: `preview_*` / Chrome browser (read-only) only if endpoints miss or daily free pools are exhausted.
   - **Stage 3 — Nourishing Signals & Personalisation Hooks (`$0.00`):**
     - **Reviews (stated pain):** `treg.google.maps.reviews:free` (30/day), `crawl4ai.trustpilot.business.reviews:free` (30/day).
     - **Ad Spend (proof of paid lead leakage):** `treg.meta-ads.library.advertiser:free` (30/day), `treg.meta-ads.library.search:free` (30/day), `scrapecreators.v1-google-company-ads:free` (30/day).
     - **Instagram (activity & DM volume):** `treg.instagram.user.profile:free` & `treg.instagram.user.posts:free` (200/day social pool) + Monid `sft /free/instagram/profile` & `/free/instagram/posts` (200/day shared).
     - **Hiring & News Triggers:** `hirebase.companies.jobs:free` (30/day), `anyapi.linkedin.search.jobs:free` (social pool), `treg.google.serp.news:free` (30/day), `treg.web.search.news:free` (30/day).
     - **Column R (Personal Hook / Common Ground):** `treg.youtube.search.videos:free`, `treg.x.user.posts:free`, `treg.reddit.search.posts:free` (200/day social pool) + Monid `sft /free/x/search` & free Reddit endpoints.
   - **Stage 3 — Email Finding, SMTP Verification & Catch-All Resolution (`$0.00`):**
     - **Find:** `treg.people.email.find:free` (30/day, 35 providers) → `blitzapi.people.email.find:free` (30/day) → `thecompaniesapi.companies.email_pattern:free` (30/day) + Monid `sft /free/people/enrich` (30/day).
     - **Verify (SMTP):** `treg.people.email.verify:free` (30/day, 20 providers) → `tomba.people.email.verify:free` (**50/day**, catch-all/disposable/role/SMTP) → `millionverifier.people.email.verify:free` (30/day) + free DNS MX check (`https://dns.google/resolve?name=<domain>&type=MX`).
     - **Catch-All Resolution:** `filtrat.people.email.verify.resolve_catchall:free` (30/day, 99.4% works) — resolve catch-all domains before rejecting.
2. **Small Paid Tier (when free daily pools are exhausted, for Apify initial bulk scrapes, or when Maaz instructs/approves):**
   - **Initial mass scraping:** Apify actors (e.g., Google Maps / directory scrapers) — price via `fetch-actor-details` first.
   - **Treg paid overflow (drop `:free` suffix, set `max_cost_usd`):** same routed endpoints (`treg.people.email.find` with `X-Treg-Route-Max-Cost: 0.05`, `treg.people.email.verify` ~$0.00075+, `filtrat.people.email.verify.resolve_catchall` $0.0009, `treg.google.maps.reviews` ~$0.00014+).
   - **Monid ultra-cheap paid:** `crawl4ai /google/maps-places` ($0.00013), `crawl4ai /google/maps-reviews` ($0.00014), `reversecontact /v2/contact/email/verify` ($0.005), `hunterio /email-finder` ($0.0245), `apollo /people/match` ($0.026, `reveal_phone_number: false`). Skip PDL ($0.28) unless explicitly approved.
3. **Approval & Accountability:**
   - Check `treg` `balance` / `monid_balance` before proposing paid calls.
   - If Maaz has not already instructed paid spend for the run, batch ALL paid needs into **ONE** concise approval ask (provider/endpoint, item count, total estimated USD, which Hot/Warm leads). Options: approve all / verification only / skip paid. Never spend uninstructed without a clear yes.
   - Use `monid_dispute` (free) or treg `feedback` on broken paid calls. Report exact spend at the end (`$0.00` or exact USD).

## Step 3: Plan, Execute, Report
State a one-line plan first, e.g. `Plan: mass-scrape GCC Healthcare Clinics, qualify/discard to 5–25 staff, nourish top 12 via combined Treg :free + Monid free pools, verify/resolve catch-alls, score, Healthcare Clinics tab.` For batches: load existing leads across all tabs first for dedupe, run Stage 1 (mass scrape) → Stage 2 (qualify & discard hard-filter fails) → Stage 3 (nourish in groups of 5 using combined Treg `:free` + Monid free pools), write, then re-read appended rows and spot-check 3 LinkedIn URLs and email columns.
Report sized to the request: single lead = fields + fit in a few lines. Batch = rows added (Hot/Warm/Cold counts), top 3 hooks, spend (`$0.00` or exact USD), remaining free-pool notes/gaps. No step recap.
