# My Outreach Assistant — Main Context for Claude Code

Context/instruction transfer from the claude.ai Project "My Outreach Assistant". This file is the main context for this repo.

---

## 1. Who / what

- **Owner:** Maaz — freelance full-stack dev (Upwork; Python, FastAPI, React, Next.js, LangChain, RAG), SE student at FAST-NUCES. Timezone Asia/Karachi (UTC+5).
- **Offer being sold:** automated system that texts missed callers within ~60 sec, qualifies them with an LLM, and books them into the contractor's calendar/FSM; per-client booked-rate dashboard. Sold **white-label to marketing agencies** (who resell to contractors) and historically direct to home-service businesses (Phoenix-area contractors).
- **Second offer (ICP `gulf-marketplaces`):** AI customer-support / inquiry automation for WhatsApp + Instagram/social DMs (auto-reply, qualification, order/booking handoff, routing to staff, support dashboard) for multi-location Gulf marketplaces.
- **Sending identity:** all outreach must go from **maaz@synconnekt.com** (set as default send-as in Gmail).
- **Related product (not part of this flow):** LeadIndex — lead-gen web app at leadindex.maazahmad.tech.

## 2. Goals

1. **Scrape/research leads autonomously** against an ICP + constraints, and write them to the Google Sheet.
2. **Draft outreach messages/emails** to those leads.

> Current split of responsibility: the `lead-router` / `lead-research` / `lead-sheet` skills handle **goal 1 only**. They explicitly treat outreach drafting, sending, follow-ups as out of scope. Goal 2 is a separate step (see §9).

## 3. Source of truth: the Google Sheet

- **Name:** Lead Engine
- **Spreadsheet ID:** `19FplLElAdzXJgs4JDIk7r-fodu1E97KJPy5DJPAAdSk`
- **URL:** https://docs.google.com/spreadsheets/d/19FplLElAdzXJgs4JDIk7r-fodu1E97KJPy5DJPAAdSk/edit?gid=426376152#gid=426376152
- **Tabs:**
  - `ICPs` (sheetId 1544751630) — one row per ICP; Maaz edits it from his phone.
  - `Agencies` (sheetId 426376152) — lead tab for the agency ICPs.
  - `Gulf Marketplaces` — lead tab for the `gulf-marketplaces` ICP.
  - One tab per ICP; tab name comes from the ICP's "Lead tab name" column. Legacy tabs are read for dedupe but never modified (except the tracking checkbox columns).
- **Tracking is checkbox-only:** whether a lead was emailed/replied etc. is read from the tracking checkbox columns (email_sent, followup_sent, email_reply, LI columns). Row colours carry no meaning. Never overwrite/delete existing rows.

### 3.1 `ICPs` columns (A–N)
`ICP name | Offer | Industries / keywords | Company size | Geography | Decision-maker titles | Hard filters (exclude if) | Hot signals | Warm signals | Cold signals | Pain to look for | Personalisation sources | Lead tab name | Notes`

Rows:
- `home-service-agencies` (created 2026-11-04) — offer = white-label Lead Response Layer; tab `Agencies`. See §4 for current rules.
- `gulf-marketplaces` (created 2026-11-15) — see §4.2; tab `Gulf Marketplaces`.

### 3.2 Lead tab columns (A–Y, standard on every lead tab; standardised 2026-11-20)
| Col | Field | Notes |
|---|---|---|
| A | Organization | |
| B | Website | identity key, with C (domain) |
| C | Contact | identity key, with B (name) |
| D | Job title | |
| E | LinkedIn (person) | must be `linkedin.com/in/<slug>` or `Not found`; never a search URL |
| F | Email (person) | personal work email only; never generic info@ (except the B2B support-inbox rule in §4.2) |
| G | Email status | `Verified (paid)` / `Published on site` / `Pattern + MX ok` / `Catch-all` / `Guess` / `Not found` |
| H | Headcount | with source |
| I | Location | |
| J | Company info | 1–3 sentences |
| K | Latest post | `YYYY-MM-DD` / `none` / `Not checked` |
| L | Posted last 30d | Yes / No / Unknown |
| M | Problems / signals | stated pain first; inferred marked `(inferred)` |
| N | Personalisation notes | 2–4 hooks, `<fact> (<source>, <date>)` |
| O | Fit | Hot / Warm / Cold |
| P | Fit reason | one sentence |
| Q | Date added | today |
| R | Personal hook / common ground | **REQUIRED, never blank** |
| S | LI request sent | checkbox (default FALSE) |
| T | request_accepted | checkbox |
| U | replied_back | checkbox |
| V | email_sent | checkbox |
| W | followup_sent | checkbox |
| X | email_reply | checkbox |
| Y | Sources | URLs |

There is no Status column. Always read `A1:Y` and write `A:Y`; read the header row first and match columns **by header name**. Research fills A–R and Y; write `FALSE` in S–X for new rows. The claude.ai skill texts (Appendix A–C) still describe the old A–T / A–Z layout with Status and Sources in the middle — this table overrides them. `Agencies backup 2026-11-20` is a pre-standardisation copy of `Agencies`; ignore it for dedupe.

## 4. ICPs — current rules

### 4.1 `home-service-agencies` (IMPORTANT: sheet row may be stale)

The `ICPs` tab row may still say "~15 staff, home-service only". Maaz has since changed the ICP in chat; **these later corrections supersede the sheet**. Update the `ICPs` row to match before the next run.

1. Original: US lead-gen/marketing agencies serving home-service businesses, ~15 staff, founder-led, founder active on LinkedIn (posted/replied within ~1 month).
2. Nov 2026 broadening: marketing agencies of **any kind** (not only home-service), under ~50 staff, ~90% US/UK and ~10% Pakistan, same `Agencies` tab.
3. Nov 10 tightening: only small agency owners, no famous/wealthy-backed founders; removed old Instantly-import leads that failed.
4. **Nov 10 latest (supersedes limits in 3):** agencies with **fewer than 10 people**, founders with **300–1,500 LinkedIn followers**. Remove any lead in the list that doesn't match.

### 4.2 `gulf-marketplaces` (added 2026-11-15)
- **Who:** founders / co-founders / CEOs / COOs / heads of customer experience or operations at **multi-location digital marketplaces and consumer brands** in the Gulf (UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman): food/restaurant delivery & cloud kitchens, restaurant groups with online ordering, e-commerce/marketplaces, grocery/quick-commerce, beauty, fashion, home services marketplaces, etc.
- **Volume signal:** receiving hundreds of customer inquiries via **WhatsApp or social media** (Instagram DMs etc.).
- **Size:** estimated multi-million USD revenue; **max ~200 employees**. Exclude mega multinational chains / big-tech platforms (Talabat, Noon, Careem, Deliveroo, Amazon, Americana, Alshaya, Majid Al Futtaim, Jahez, HungerStation, etc.).
- **Helpful:** active Instagram account (note handle + follower count).
- **Best (Hot) signal:** publicly expressed pain with customer support, response times, WhatsApp/DM overload, or difficulty keeping business processes seamless; also bad reviews about slow/no response, hiring for customer-support roles, expansion to new locations.
- **Sources:** LinkedIn first (manual browsing via Claude in Chrome on Maaz's Brave browser), Google Maps for locations, web/Instagram, then paid (treg / Apify / Vibe Prospecting) per spend policy.

- **B2B segment (added 2026-11-18, same ICP and same `Gulf Marketplaces` tab):** B2B digital marketplaces in food suppliers, retail, wholesale, e-commerce and agriculture, in the **UK and Pakistan (~50/50)**, **under 50 employees**, founder/CEO as contact. Email rule: verified decision-maker email only — **never include catch-all**; if no verified founder/CEO email, include the **business support email** and mark it `Generic support inbox` in column N (generic inboxes never count towards Hot). Note the segment ("B2B UK" / "B2B PK") in column J.

Standing rule: **For LinkedIn profiles and posts, call Treg (`treg.linkedin.*:free`) / Monid (`sft /free/linkedin/*`) endpoints first; fall back to `preview_*` / Chrome browser (read-only) only if endpoints miss or daily free pools are exhausted.**

## 5. Workflow — three skills

Skills live in `anthropic-skills:` (synced into Claude's environment): `lead-router`, `lead-research`, `lead-sheet`. Full text is reproduced in Appendix A–C.

```
lead-router  (orchestrator: classify prompt → run minimum steps → report once)
   ├── lead-research  (FIND → ENRICH → VERIFY → SCORE)
   └── lead-sheet     (ICP mode + WRITE mode, Google Sheets I/O)
```

### 5.1 The "Google Sheet call"
Done through the Google Sheets connector/MCP:
1. `get_spreadsheet` (spreadsheetId above) → list tabs; create the lead tab + header row (bold, frozen) if missing.
2. `get_values` on `ICPs!A1:N` → load the ICP; `get_values` on `<Tab>!A1:Y` → header + existing leads.
3. **Dedupe** across ALL tabs on website domain + full name.
4. Order rows Hot → Warm → Cold; `append_values` to `<Tab>!A:Y`, valueInputOption `USER_ENTERED`, all 25 columns (S–X = FALSE).
5. Re-read the appended range, confirm row count, spot-check 3 LinkedIn URLs + email columns.

### 5.2 The "skills call" (how a run executes)
1. **Detect** — ICP, inputs (company names, URLs, LinkedIn URLs, pasted rows), quantity (default 15, max 20 unless Maaz asks for more), constraints, verbs.
2. **Route** (table in Appendix A). Typical: "N leads for <ICP>" → FIND → ENRICH → VERIFY → SCORE → WRITE.
3. **Plan** — state a one-line plan first; task list for 3+ steps or 5+ leads.
4. **Execute** — load existing leads for dedupe; collect ~1.5× batch size as candidates; enrich in groups of 5; drop Cold leads that fail hard filters; write.
5. **Report once** — rows added (Hot/Warm/Cold counts), top 3 hooks, spend, gaps. No step recap.

### 5.3 Step summary
- **FIND:** 4–8 distinct web searches from ICP keywords + geography; fetch homepage + About/Team; keep only companies passing hard filters; find one decision-maker per company; LinkedIn URL must be a real `/in/` profile.
- **ENRICH:** company info → LinkedIn recent posts (browser, read-only: no likes/comments/connects/messages) → problems/signals → personalisation hooks → **column T personal hook/common ground** (public background only; no family/health/politics/religion; ends with `Common ground: <link to Maaz>` or `Common ground: none found`).
- **VERIFY (email):** free first — published on site → pattern from other published addresses → MX check via `https://dns.google/resolve?name=<domain>&type=MX`. Paid verification only for Hot/Warm, after approval. Never label `Verified` without a paid SMTP result.
- **SCORE:** Hot needs (right persona + confirmed `/in/` URL) AND (email Verified/Published/Pattern+MX) AND (≥1 strong signal: posted in 30d, stated matching pain, or trigger within 6 months). Cold if hard-filter fail / wrong persona / 12+ months inactive without personal email / wrong business type. Else Warm.

## 6. Spend policy (Combined Treg `:free` + Monid free-first)

- **3-stage funnel:** (1) Mass-scrape initial raw candidate list (Apify or bulk search) → (2) **Qualify & discard** hard-filter fails first using fast free qualification endpoints → (3) **Nourish qualified leads only** by exhausting **both** Treg `:free` (resets 00:00 UTC) and Monid `$0.00` daily pools in tandem. See `lead-router-SKILL.md` for the full endpoint list.
- **Free pools (`$0.00`, use fully every day):**
  - **Treg `:free`:** Google Maps (`treg.google.serp.maps:free`, `treg.google.maps.reviews:free`, `crawl4ai.trustpilot.business.reviews:free`), company/people qualification & enrichment (`treg.companies.search:free`, `treg.companies.enrich:free`, `hunter.companies.enrich:free`, `treg.people.search:free`, `treg.people.enrich:free`, `parallel.people.search:free`, `crawl4ai.web.extract.structured:free`, `treg.web.extract:free`, `treg.web.crawl:free`), LinkedIn endpoint-first (`treg.linkedin.user.profile:free`, `treg.linkedin.user.posts:free`, `treg.linkedin.company.*:free`), email finding/SMTP/catch-all resolution (`treg.people.email.find:free`, `blitzapi.people.email.find:free`, `thecompaniesapi.companies.email_pattern:free`, `treg.people.email.verify:free`, `tomba.people.email.verify:free`, `millionverifier.people.email.verify:free`, `filtrat.people.email.verify.resolve_catchall:free`), and nourishing signals (Meta/Google Ad Libraries, Instagram, jobs/hiring, Google/web news, YouTube/X/Reddit for Column R).
  - **Monid `$0.00`:** `apollo /mixed_people/api_search`, `tinyfish /free/search`, `tinyfish /free/fetch`, `sft /free/linkedin/*`, `sft /free/people/*`, `sft /free/instagram/*`, `sft /free/x/search`, free Reddit.
- **Small paid tier (Apify initial bulk scrapes, treg paid overflow, Monid ultra-cheap paid):** Fine when Maaz instructs it; otherwise batch all paid needs into ONE approval request (tool, item count, estimated cost, which leads). Report spend at the end.

## 7. Hard rules (summary)

- Never invent data: use `Not found` / `Not checked`. Everything must come from something read in the run; cite URLs.
- Column R (`Personal hook / common ground`, formerly T) filled on every row before reporting done.
- LinkedIn: use Treg/Monid endpoints first; fall back to read-only browser only if endpoints miss or daily free pools run out.
- Never overwrite/delete existing sheet rows.
- Never ask Maaz which skill to use; ask at most ONE clarifying question on ambiguous prompts (ICP + how many; default 15).
- Outreach drafting/sending/follow-ups are out of scope of the lead skills.

## 8. Tool/connector inventory

| Need | Tool |
|---|---|
| Sheet read/write | Google Sheets MCP (`get_spreadsheet`, `get_values`, `append_values`, `update_values`, `update_spreadsheet`) |
| Initial mass scrape | Apify MCP (Google Maps / directory scrapers) or bulk search |
| Free qualification & nourishment | **Treg MCP (`:free` daily pool)** + **Monid MCP (`$0.00` free endpoints)** — combine both daily |
| LinkedIn reading | Treg (`treg.linkedin.*:free`) + Monid (`sft /free/linkedin/*`) first → `preview_*` / Chrome browser fallback (read-only) |
| Paid overflow | Treg (without `:free`, `max_cost_usd` cap), Monid ultra-cheap paid, Apify MCP |
| Email drafts/send | Gmail MCP (`create_draft`, `send_message`); send-as maaz@synconnekt.com |

## 9. Goal 2 — outreach drafting (not yet codified as a skill)

Copy/offer methodology (Nick Saraev) — follow when drafting cold emails and LinkedIn DMs:
@context/copywriting-framework.md
@context/offer-formula.md

No outreach skill exists yet. Known constraints to encode:
- Send from maaz@synconnekt.com.
- Use sheet columns as inputs: N (business hooks), T (personal hook/common ground), M (pain), P (fit reason). Hot/Warm leads first; skip rows whose `email_sent` checkbox is TRUE.
- Drafting/sending is moving to the outreach app (see `docs/scope.md`); it ticks `email_sent`, `followup_sent`, `email_reply` itself.
- Offer per ICP: agencies = white-label 60-sec text-back → LLM qualification → booking → booked-rate dashboard; gulf-marketplaces = WhatsApp/Instagram inquiry automation + support dashboard.
- **Outreach app:** `outreach-app/` (Next.js + SQLite, see its README) now covers drafting, campaigns, sending from multiple Mailboxes, reply detection and checkbox tracking. The old `outreach/app/server.py` outbox is superseded; never run both against the same mailbox. Its Leads page lets Maaz delete rows he selects (each is copied to a `Deleted leads` tab first); Claude itself still never deletes sheet rows.

---

# Appendix A — lead-router SKILL.md

```markdown
# Lead Router (orchestrator)

Classify the prompt into intents, run the minimum set of steps in pipeline order, report once. Never ask Maaz which skill to use. Steps are implemented in two other skills: `lead-research` (find, enrich, verify email, score) and `lead-sheet` (ICPs and writing to the sheet).

## Step 1: Detect
Extract: ICP named or implied; inputs given (company names, websites, person names, LinkedIn URLs, emails, pasted rows, a sheet tab); quantity (default 15, max 20) and constraints (geo, size, exclusions); verbs (find / research / enrich / verify / score / save / edit ICP).

## Step 2: Route
| Prompt shape | Run |
|---|---|
| ICP create/edit/list, or ICP referenced that does not exist | lead-sheet (ICP mode), then continue original request |
| 'N leads for <ICP>' / build a batch / find prospects | Full pipeline: lead-research FIND, ENRICH, VERIFY, SCORE, then lead-sheet WRITE |
| Company names/URLs only, wants people | FIND (decision-maker part), ENRICH, VERIFY, SCORE |
| Person or LinkedIn URL, wants research | ENRICH, VERIFY, SCORE |
| 'verify/find email for ...' | VERIFY only |
| 'score / rescore ...' | SCORE only (load records from sheet if referenced) |
| 'what is <person> posting' / 'personalisation for ...' | ENRICH (posts + personalisation only) |
| 'Fill gaps / refresh <tab>' | Read tab, per row run only steps for empty or 'Not checked' fields, SCORE, update rows in place |
| Pasted leads + 'save' | SCORE if fit missing, then WRITE |
| Ambiguous one-liner ('leads?') | Ask ONE question: which ICP + how many; default 15 |

Rules:
- Add WRITE at the end whenever new lead rows were produced and the ICP/tab is known, unless Maaz said not to save. Single-lead quick checks with no ICP: show result, offer to save in one line.
- Every lead row MUST have column T "Personal hook / common ground" filled before the run is reported done (never leave blank, never ask the user). Research personal background (origin story, prior career, alma mater, books, podcasts, hobbies they post publicly) with source + date; end with "Common ground: <link to Maaz>" or "Common ground: none found". Label weak items "Weak/unverified:". No sensitive/private content. Sheet columns are A-T: always read A1:T and write A:T, and check the header row first.
- Always SCORE after anything that changes lead data. Skip steps whose output is already present and fresh.
- Outreach drafting, sending, follow-ups are out of scope: say so, do the lead part only.

## Spend policy (paid tools)
Free first. Paid tools: Vibe Prospecting (match/enrich prospects; run estimate-cost first), Apify (LinkedIn post scraper, email verifier, Google Maps scraper). Use only for Hot/Warm leads still missing a decision-maker, posts, or a verified email. Batch ALL paid needs for the run into ONE request: tool, item count, estimated cost, which leads. Ask (approve all / verification only / skip paid). Never spend without a clear yes. Report spend at the end.

## Step 3: Plan, execute, report
State a one-line plan first, e.g. 'Plan: find owners for 3 companies, enrich, verify, score, Agencies tab.' Use a task list for 3+ steps or 5+ leads. For batches: load existing leads first for dedupe, collect ~1.5x the batch size as candidates, enrich in groups of 5, drop Cold leads that fail hard filters, write, then re-read appended rows and spot-check 3 LinkedIn URLs and email columns.
Report sized to the request: single lead = fields asked for + fit in a few lines. Batch = rows added (Hot/Warm/Cold counts), top 3 hooks, spend, gaps. No step recap.
```

# Appendix B — lead-research SKILL.md

```markdown
# Lead Research (FIND, ENRICH, VERIFY, SCORE)

One person per row. Never invent data: use `Not found` or `Not checked`. Everything must come from something read in this run; cite URLs. Spend policy and routing live in `lead-router`; column layout lives in `lead-sheet`.

## FIND
Companies: run 4-8 distinct WebSearch queries from the ICP keywords + geography (e.g. `"<keyword>" agency <state>`, `site:clutch.co <keyword>`, directories, association lists). Fetch homepage + About/Team. Keep only companies passing the ICP hard filters; skip anything already in the sheet (dedupe key: website domain + full name). Local-business ICPs: Apify Google Maps is a paid fallback (ask first).
Decision-maker, in order: team/About page names matching ICP titles; WebSearch `site:linkedin.com/in "<company>" (owner OR founder OR CEO)`; press, podcasts, BBB, filings. One primary contact per company (a second only if clearly a buyer).
LinkedIn URL must be `linkedin.com/in/<slug>` with headline/company matching. Otherwise `Not found`. Never write a search-results URL.
Output: company, website, name, title, linkedin_url, location, headcount (with source), sources.

## ENRICH (groups of 5)
1. Company info (free): what they do, who they serve, founded, locations, size, reviews, launches, hiring, awards, press. 1-3 sentences.
2. LinkedIn posts: open the browser at `https://www.linkedin.com/in/<slug>/recent-activity/all/`, read the last ~5 posts (date, gist, engagement). Do not like, comment, connect or message. Fill latest post date and 'posted last 30d' (Yes/No/Unknown). If the browser is unavailable: `Not checked`, and flag Hot/Warm leads for the paid Apify post-scraper fallback. Also check company page, X, blog, podcast.
3. Problems/signals: stated pain first (quote under 15 words or paraphrase, with date); inferred signals marked `(inferred)`. Prefer the ICP's 'pain to look for'.
4. Personalisation notes: 2-4 hooks, most specific first: published numbers, recent post topic, new office/hire/launch, award, podcast quote, review mentioning response time. Format `<fact> (<source>, <date>)`. Keep business hooks free of personal/family content. Nothing older than 18 months unless nothing else exists (label `old`).
5. Personal hook / common ground (column T, mandatory for every lead): search the founder's public background (About page, podcast bios/interviews, LinkedIn About, books, awards, prior career, alma mater, public hobbies they post about). Format `<fact> (<source>, <date>)`; prefix unconfirmed items `Weak/unverified:`; skip family details, health, politics, religion and anything private. End with `Common ground: <link to Maaz's background>` or `Common ground: none found`. Never leave blank.

## VERIFY (email)
Free, always: (1) email published on site/press/directory for that person = `Published on site`; (2) else learn the pattern from another published address at the domain (first@, first.last@, flast@), default `first@domain` marked `Guess` if no evidence; (3) MX check via fetch `https://dns.google/resolve?name=<domain>&type=MX`: no MX = `Not found`; MX ok + evidence-based pattern = `Pattern + MX ok`; (4) generic inboxes (info@, contact@) go in notes only, email = `Not found`.
Paid (ask first, Hot/Warm only, status Guess or Pattern + MX ok): Apify email-verifier actor (`search-actors` 'email verifier', price via `fetch-actor-details`) or Vibe Prospecting `enrich-prospects` (estimate-cost first). Map: deliverable = `Verified (paid)`, accept-all = `Catch-all`, undeliverable = try next pattern once else `Not found`. Never label anything Verified without a paid SMTP result.

## SCORE
Cold if any: fails an ICP hard filter; wrong persona with no better contact; no LinkedIn activity in 12+ months AND no personal email; not the ICP's business type.
Hot needs all three: (1) right persona with confirmed `/in/` URL; (2) email status Verified (paid), Published on site, or Pattern + MX ok; (3) at least one strong signal: posted in last 30 days, a stated pain matching the ICP pain, or a trigger (hiring, expansion, new office, launch, growth number) within 6 months.
Warm: everything else in-ICP.
Fit reason: one sentence naming the decisive signals. Rescore after any paid data arrives.
```

# Appendix C — lead-sheet SKILL.md

```markdown
# Lead Sheet (ICP profiles + writing leads)

Spreadsheet ID: `19FplLElAdzXJgs4JDIk7r-fodu1E97KJPy5DJPAAdSk` (Google Sheets connector).

## ICP mode
ICPs live in a tab named `ICPs`, one row per ICP (Maaz can edit it on his phone). Columns: ICP name | Offer | Industries / keywords | Company size | Geography | Decision-maker titles | Hard filters (exclude if) | Hot signals | Warm signals | Cold signals | Pain to look for | Personalisation sources | Lead tab name | Notes.
- Create: ask only for fields not yet given (max 4 per round, offer sensible options), append the row, create the lead tab with headers if missing.
- Edit: read the row, show current values compactly, update only changed cells.
- List: ICP name, offer, lead tab, one line each.
- If the `ICPs` tab does not exist, create it with the header row above.

## Lead columns (A-T, identical on every ICP tab)  [now A-Z: see §3.2 — U-Z are tracking checkboxes]
A Organization | B Website | C Contact | D Job title | E LinkedIn (person) | F Email (person) | G Email status (Verified (paid) / Published on site / Pattern + MX ok / Catch-all / Guess / Not found) | H Headcount | I Location | J Company info | K Latest post (YYYY-MM-DD / none / Not checked) | L Posted last 30d (Yes/No/Unknown) | M Problems / signals (stated first, inferred marked) | N Personalisation notes (2-4 hooks with source + date) | O Fit (Hot/Warm/Cold) | P Fit reason | Q Sources | R Date added | S Status (default New) | T Personal hook / common ground (REQUIRED, never blank: personal/professional background facts with `(source, date)`; weak items prefixed `Weak/unverified:`; ends with `Common ground: <link to Maaz>` or `Common ground: none found`).
Rules: E must be a `/in/` URL or `Not found`; F is a personal work email only; never fabricate.

## WRITE mode
1. `get_spreadsheet` to list tabs. If the ICP's lead tab is missing, add it and write the header row (bold, frozen). On existing tabs, read the header row first and match it; never assume the column count.
2. Dedupe: read Website and Contact across ALL tabs (including legacy tabs, which are never modified); skip leads whose domain + name already exist; report skips.
3. Order rows Hot, Warm, Cold. `append_values` to `<Tab>!A:Z` (all columns), USER_ENTERED, one row per lead; date_added = today; status = New; U-Z = FALSE.
4. Re-read the appended range to confirm the row count.
Never overwrite or delete existing rows.
```
