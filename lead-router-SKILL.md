---
name: "lead-router"
description: "Orchestrates lead runs; now always fills column T (Personal hook / common ground) for every lead row."
---

# Lead Router (orchestrator)

Classify the prompt into intents, run the minimum set of steps in pipeline order, report once. Never ask Maaz which skill to use. Steps are implemented in two other skills: `lead-research` (find, enrich, verify email, score) and `lead-sheet` (ICPs and writing to the sheet). Load them with the Skill tool when needed.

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
| Ambiguous one-liner ('leads?') | Ask ONE question (AskUserQuestion): which ICP + how many; default 15 |

Rules:
- Add WRITE at the end whenever new lead rows were produced and the ICP/tab is known, unless Maaz said not to save. Single-lead quick checks with no ICP: show result, offer to save in one line.
- Every lead row MUST have column T "Personal hook / common ground" filled before the run is reported done (never leave blank, never ask the user). Research personal background (origin story, prior career, alma mater, books, podcasts, hobbies they post publicly) with source + date; end with "Common ground: <link to Maaz>" or "Common ground: none found". Label weak items "Weak/unverified:". No sensitive/private content. Sheet columns are A-T: always read A1:T and write A:T, and check the header row first.
- Always SCORE after anything that changes lead data. Skip steps whose output is already present and fresh.
- Outreach drafting, sending, follow-ups are out of scope: say so, do the lead part only.

## Spend policy (paid tools)
Free first. Paid tools: Vibe Prospecting (match/enrich prospects; run estimate-cost first), Apify (LinkedIn post scraper, email verifier, Google Maps scraper). Use only for Hot/Warm leads still missing a decision-maker, posts, or a verified email. Batch ALL paid needs for the run into ONE request: tool, item count, estimated cost, which leads. Ask with AskUserQuestion (approve all / verification only / skip paid). Never spend without a clear yes. Report spend at the end.

## Step 3: Plan, execute, report
State a one-line plan first, e.g. 'Plan: find owners for 3 companies, enrich, verify, score, Agencies tab.' Use a task list for 3+ steps or 5+ leads. For batches: load existing leads first for dedupe, collect ~1.5x the batch size as candidates, enrich in groups of 5, drop Cold leads that fail hard filters, write, then re-read appended rows and spot-check 3 LinkedIn URLs and email columns.
Report sized to the request: single lead = fields asked for + fit in a few lines. Batch = rows added (Hot/Warm/Cold counts), top 3 hooks, spend, gaps. No step recap.