---
name: "lead-router"
description: "Orchestrates lead research & outreach-prep runs for Maaz's active ICPs (Healthcare Clinics & Specialty F&B Wholesalers in GCC/SEA), enforcing seasonal geo gates, strict 5-25 staff filters, Monid MCP free-first tooling, and mandatory Personal hook / common ground."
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
- **Micro-lists over broad scrapes:** Prioritize signal-verified quality over volume. Drop any candidate that fails hard filters before spending enrichment or verification calls.
- **Email & catch-all policy:** Verify a direct decision-maker work email first. **Never include catch-all addresses** (reject/blank them). If only a generic business/trade inbox (`orders@`, `sales@`, `info@`) exists, explicitly flag it as `Generic business inbox` and **never score the row as Hot** (max Warm).
- **Mandatory Personal hook / common ground (column R on A:Y standard tabs):** Every lead row MUST have `Personal hook / common ground` filled before the run is reported done (never leave blank, never ask). Cite `<fact> (<source>, <date>)`; prefix unconfirmed items `Weak/unverified:`; end with `Common ground: <link to Maaz>` or `Common ground: none found`. No sensitive/private content.
- **Sheet headers:** Always read the tab's header row first (`A1:Y1`) and map columns by header name (standard tabs are A–Y with tracking checkboxes `FALSE` in S–X and `Sources` in Y).
- **Always SCORE** after anything that changes lead data. Skip steps whose output is already present and fresh.
- **Add WRITE** at the end whenever new lead rows were produced and the ICP/tab is known, unless Maaz said not to save.

### Outreach Rules (when drafting is requested)
- **LinkedIn first:** Blank connection request → only after acceptance, send **one** under-35-word, zero-pitch operational A-or-B question that **never mentions "AI"**.
- **Cold email:** Strictly plain-text Email 1 **under 55 words, zero links** (never include `maazahmad.tech` until the prospect replies), anchored to the single ICP-specific workflow leak, followed by two brief follow-ups on **Day 3** and **Day 7**.

## Spend Policy (Monid MCP Free-First Strategy)
Always exhaust **$0.00 free tools** before proposing any paid spend:
1. **Free Tier ($0.00 — use freely, no approval needed):**
   - Built-in web search/fetch + browser (`preview_*` / Chrome) for manual LinkedIn recent-activity checks.
   - Free DNS MX lookup (`https://dns.google/resolve?name=<domain>&type=MX`).
   - **Monid MCP free endpoints (`$0.00/call`):**
     - `apollo /mixed_people/api_search` (**$0.00/call**, healthy — search decision-makers by title, seniority, company & GCC/SEA location!)
     - `tinyfish /free/search` (live web/news search, 500/hr)
     - `tinyfish /free/fetch` (batch-fetch up to 10 URLs/call, 1,000 URLs/day — ideal for homepages, About/Team, wholesale/trade pages, WhatsApp/booking buttons)
     - `sft /free/linkedin/search` (find `/in/` profiles by title/company/location, 30/day)
     - `sft /free/linkedin/enrich` (public LinkedIn profile bio/experience for personal hooks & fake-profile cross-check, 30/day)
     - `sft /free/people/search-by-description` (plain-English founder search, 30/day)
     - `sft /free/people/enrich` (free work email lookup, 30/day — try first before paid email waterfall)
     - `sft /free/instagram/profile` & `/free/instagram/posts`, `sft /free/x/search`, and free Reddit/social endpoints (200/day shared — buying signals & hooks)
2. **Ultra-Cheap Paid Monid Tier (Hot/Warm leads ONLY, stop-at-first-hit waterfall — ask first):**
   - Google Maps places: `crawl4ai /google/maps-places` ($0.00013/call) or `litescrape /google/maps` ($0.00015/call)
   - Google Maps reviews (missed-call / slow-reply signals): `crawl4ai /google/maps-reviews` ($0.00014/call) or `litescrape /google/reviews` ($0.00015/call)
   - LinkedIn posts (only if browser unavailable): `litescrape /linkedin/company-posts` ($0.00015/call), `scrapecreators /linkedin/profile` ($0.00188/call), `ploid /linkedin/posts` ($0.003/call)
   - **Clay-style Email Waterfall** (verify candidate first, stop at first deliverable hit, **reject catch-all**): `reversecontact /v2/contact/email/verify` ($0.005/email) → if missing/undeliverable: `hunterio /email-finder` ($0.0245/hit) → `apollo /people/match` ($0.026/hit, `reveal_phone_number: false`) → verify found email (`reversecontact` $0.005 or `hunterio /email-verifier` $0.01225). Skip PDL ($0.28) unless Maaz explicitly approves.
3. **Approval & Accountability:**
   - Check `monid_balance` before proposing paid calls.
   - Batch ALL paid needs for the run into **ONE** concise approval ask: exact Monid provider/endpoint, item count, total estimated USD, and which Hot/Warm leads. Options: approve all / verification only / skip paid. Never spend without a clear yes.
   - Use `monid_dispute` (free) on any paid run that returns broken/empty data. Report total spend at the end.

## Step 3: Plan, Execute, Report
State a one-line plan first, e.g. `Plan: find 12 GCC Healthcare Clinics (5-25 staff), enrich via free Monid, verify, score, Healthcare Clinics tab.` For batches: load existing leads across all tabs first for dedupe, collect ~1.5x candidates passing hard filters, enrich in groups of 5, drop Cold/out-of-ICP leads, write, then re-read appended rows and spot-check 3 LinkedIn URLs and email columns.
Report sized to the request: single lead = fields + fit in a few lines. Batch = rows added (Hot/Warm/Cold counts), top 3 hooks, spend ($0.00 or exact USD), gaps. No step recap.
