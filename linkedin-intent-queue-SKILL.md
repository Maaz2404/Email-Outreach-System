---
name: "linkedin-intent-queue"
description: "Overnight / on-demand high-intent LinkedIn prospecting workflow across any $2M–$10M non-enterprise SMB (24–48h signals only, no cap on qualified leads added), running 100% off-session via Treg :free + Monid $0.00 APIs and writing to the 'LinkedIn Queue' tab in Lead Engine."
---

# LinkedIn Intent Queue (Overnight / On-Demand Workflow)

Finds high-intent SMB decision-makers from the **past 24–48 hours ONLY**, qualifies them against the **$2M–$10M non-enterprise** filter, drafts ready-to-paste warm-up comments and DMs, and appends **every** qualifying lead (no cap per run) to the **`LinkedIn Queue`** tab in the Lead Engine Google Sheet (`19FplLElAdzXJgs4JDIk7r-fodu1E97KJPy5DJPAAdSk`).

**Account safety rule:** Run **100% off-session** via Treg `:free` + Monid `$0.00` APIs. NEVER open or automate Maaz's logged-in LinkedIn browser session.

## 1. Target ICP & Hard Filters (Industry-Agnostic)
- **Industries:** Any B2B or B2C business (not limited to healthcare or wholesale).
- **Geography:** Global (English-speaking markets + GCC/SEA).
- **Size / Revenue:** Small-to-medium, **$2M–$10M estimated annual revenue** (use ~15–80 employees as a proxy when revenue is not explicitly stated).
- **Decision-makers:** Founder, Co-founder, Owner, CEO, COO, Managing Director, VP/Head of Operations, Practice/General Manager, Head of Sales/Growth.
- **Hard exclusions (discard immediately):**
  - Enterprise / Fortune 500 / publicly traded companies / mega-chains (>150 staff or >$20M rev).
  - Solo freelancers / micro-businesses (<$500K rev or <8 staff).
  - Recruiters, staffing firms, or agencies/SaaS vendors pitching automation/lead-gen to the same crowd.
  - Anyone without a verified `linkedin.com/in/<slug>` URL.
- **Strict Freshness Window:** **Past 24–48 hours ONLY** for all posts, comments, job spikes, and negative reviews. Discard anything older than 48h.
- **Quantity:** **No cap** — add every lead that passes all filters within the daily `$0.00` Treg `:free` + Monid pools.

## 2. Check All 5 Intent Streams (`$0.00` Off-Session APIs)
1. **Stream 1 — `Post Ask` (24–48h):** `treg.linkedin.search.posts:free` searching latest posts with buying/pain phrases (`"anyone recommend"`, `"looking for automation"`, `"WhatsApp"`, `"missed calls"`, `"manual data entry"`, `"order entry"`, `"leads slipping"`, `"CRM"`, `"customer support overload"`).
2. **Stream 2 — `Creator Comment` (24–48h):** `treg.linkedin.post.detail:free` pulling commenters (ignore passive likes) on recent high-engagement posts about ops bottlenecks, lead response, WhatsApp/DM automation, or workflow scaling.
3. **Stream 3 — `Active Ad` (last 30d ads + recent activity):** `crawl4ai.linkedin.search.ads:free` + `treg.meta-ads.library.search:free` finding SMBs actively spending on paid ads → resolve Founder/COO/Ops Lead via `treg.people.search:free` + `treg.linkedin.user.profile:free`.
4. **Stream 4 — `Hiring` (24–48h):** `anyapi.linkedin.search.jobs:free` + `hirebase.companies.jobs:free` spotting SMBs hiring manual admin, customer support, receptionist, or order-entry coordinators.
5. **Stream 5 — `Review Pain` (24–48h):** `treg.google.maps.reviews:free` + `crawl4ai.trustpilot.business.reviews:free` catching fresh 1–3★ complaints about slow responses / missed calls / unanswered messages → map to Founder/Ops Lead `/in/`.

## 3. Qualify, Dedupe & Draft
1. Read `LinkedIn Queue!A1:P` first via Google Sheets MCP (create the tab with bold frozen header row `A1:P1` if missing). Dedupe on normalized `LinkedIn URL` (skip anyone already in the sheet).
2. Qualify surviving candidates via `treg.companies.enrich:free` / `hunter.companies.enrich:free` (confirm $2M–$10M SMB, non-enterprise) and `treg.linkedin.user.profile:free` + `treg.linkedin.user.posts:free` (confirm active `/in/` profile).
3. For every qualified lead, draft:
   - **Warm-up comment:** 1 short, non-pitchy sentence replying to the *idea* in their post/comment (never *"I saw you commented..."*). Leave blank only if the signal is not a commentable post.
   - **DM draft:** Under 35 words, zero pitch, **never mentions "AI"**, operational A-or-B question tied directly to their exact 24–48h signal.

## 4. Write to `LinkedIn Queue` Tab (`A:P`)
Columns (`A1:P1`):
`Date added | Name | Job title | Company | Website | Est. size / revenue | Location | LinkedIn URL | Signal type | Signal age | Signal summary | Signal URL | Warm-up comment | DM draft | Status | Notes`

- Set `Status = New`, `Notes = ""`, `Date added = today (YYYY-MM-DD)`.
- Append all qualifying leads (no limit) via `append_values` (`USER_ENTERED`), re-read appended rows to confirm count, and report a brief summary (total added, breakdown by signal type, top 3 highest-intent leads, `$0.00` spend).
