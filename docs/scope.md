# Outreach app — v1 scope

Agreed 2026-11-20. Replaces the makeshift outbox in `outreach/app/` (stdlib Python, JSON files, one Hostinger mailbox via the Mail REST API). Single user. Terms are defined in `GLOSSARY.md`; research behind the limits is in `docs/research/`.

## Stack and hosting
- One **Next.js** app (UI, API routes and the in-process scheduler) + **SQLite** for sending state.
- Mail over **SMTP (send) + IMAP (read)** with app passwords via nodemailer + imapflow — one code path for every provider.
- Free LLM via OpenAI-compatible endpoints: Experiential Labs `:free` models first, then Gemini free tier (may train on prompts), then Groq. NVIDIA build isn't available in Pakistan.
- Google Sheets API with a service account the Lead Engine sheet is shared with.
- Hosting: see `docs/adr/0001-free-gcp-vm-behind-cloudflare-tunnel.md`.

## Leads (the sheet is the source of truth)
- The app keeps **no copy of lead data**. It reads a Lead list (tab) live on open/refresh and writes each change straight to the sheet.
- Columns are located **by header name**; the standard header is `CLAUDE.md` §3.2 (A–Y, no Status column).
- A Lead is identified by **Website + Contact**. The app remembers row numbers as a hint, re-checks B/C before every write, and re-reads the tab to relocate a row if they don't match.
- Editable in the app: tracking checkboxes (S–X), Email (F), LinkedIn (E, shown as a clickable link). Research columns are read-only.
- "New Lead list": create a new tab (or spreadsheet) with the standard header.
- Tracking is checkbox-only. Row colours mean nothing. The app never writes a Status.

## Mailboxes
- v1: `maaz@synconnekt.com` (Hostinger Email) and `maazahmad2404@gmail.com` (free Gmail, needs 2-Step Verification for an app password; 500/day cap, keep cold volume low).
- Credentials stored encrypted on the server.
- A Mailbox belongs to at most one active Campaign.

## Campaigns, drafting, sending
1. Create a Campaign: name, one or more Mailboxes, Drafting brief.
   - **4-step** brief: Personalisation, Who am I, Offer, CTA. The LLM follows meaning and tone, never copies verbatim; Personalisation gets the most freedom and draws on the Lead's sheet columns (J, M, N, P, R).
   - **Example email** brief: one full example email to imitate.
   - Either method takes optional **Model emails** (past emails that performed well).
2. Select Leads in the table → **Draft** (button or right-click). Auto-rejected, with a reason list: no valid address in F (blank / `Not found`), `email_sent` already TRUE, on the Suppression list, already in a Campaign.
3. Review / edit / regenerate each Draft; **Confirm** one or all.
4. Set a send **period** (start + end). Leads are split **equally** across the Campaign's Mailboxes; each Mailbox's share is sent at **random intervals** inside the period. No timezone or working-hours logic. Warn (don't block) above ~50/day per Mailbox.
5. On send: tick `email_sent`.
- Retries: only for connection / temporary (4xx) failures — 2 retries (5 min, 30 min), then `failed`. Bounces and permanent (5xx) errors are never retried.
- A Mailbox that starts failing pauses only its own emails and shows a warning with a "reassign to other Mailboxes" action; nothing is moved silently.
- Several Campaigns may run at once (they cannot share a Mailbox).

## Follow-ups
- UI: a manual **Follow-up** action on each sent email — type the text, sent from the same Mailbox in the same thread; ticks `followup_sent`.
- Code (not exposed in the UI yet): automatic follow-ups — follow-up brief, wait days, 0–2 follow-ups, LLM-drafted, batch-confirmed, cancelled by any Reply.

## Replies
- IMAP polled every 1–2 min per Mailbox.
- A **Reply** = inbound mail from an address we emailed (matched on sender address, not thread, so pre-app sends are covered). Mail from another address at the same domain is flagged for review, not counted.
- LLM assigns a **Reply category**; editable by hand.

| Category | Ticks `email_reply` | Pending follow-ups | Suppression list | Positive |
|---|---|---|---|---|
| Interested | yes | cancelled | no | yes |
| Not now | yes | cancelled | no | no |
| Not interested | yes | cancelled | added | no |
| Wrong person | yes | cancelled | no | no |
| Out of office | no | kept | no | — |
| Bounce | no | cancelled | added | — |

- **Suppression list**: global, address and domain level; also manual adds.

## Stats
Per Lead (not per email): sent, bounced, replied, positive reply — broken down by Campaign, Mailbox, and first email vs Follow-up. A/B testing = run two Campaigns with different briefs and compare.

## Cut-over
- Pause or drain the old outbox queue before switching on the new app.
- No backfill from `sent_log.json`: the sheet's `email_sent` checkboxes are the record.

## Out of scope (v1)
Open/click tracking (unreliable under Apple MPP / Gmail proxy, hurts deliverability) · email warmup · lead finding (stays in the Claude lead skills) · LinkedIn automation (no API; manual checkboxes only) · reply notifications · LLM-suggested replies · automatic follow-ups in the UI · timezone / working-hours sending.

## Possible later
Expose automatic follow-ups · Telegram reply alert · slow daily-volume ramp for new Mailboxes · stats on which Model emails perform best · Hostinger `message.received` webhook instead of polling.

## Not possible / not advisable
- LinkedIn sending or reading via API (no official API for individuals).
- Reliable open rates.
- High-volume cold email from Hostinger Email (ToS: "legal, solicited emails"; mailbox can be blocked) or personal Gmail — keep volume low.
