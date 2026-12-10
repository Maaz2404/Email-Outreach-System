# Outreach app

Single-user cold-email tool for the Lead Engine sheet. Scope: `../docs/scope.md`. Terms: `../GLOSSARY.md`. Hosting: `../docs/adr/0002-azure-for-students-vm.md`.

**Flow:** Leads (live from the sheet) → select → **Draft** into a Campaign (free LLM + the Campaign's Drafting brief) → review → **Confirm** → **Schedule** (random intervals in a period, split equally across the Campaign's Mailboxes) → sent → replies picked up over IMAP, categorised, and ticked on the sheet. Unanswered first emails then enter the **Follow-ups** tab: a daily Line-up per Mailbox, drafted at 10:00 PKT, confirmed by you, sent in the same thread (ADR 0003). Every Mailbox has a **Daily limit** (default 30, warns only), a **Follow-up share** (default 15) and an optional **Hard cap** that holds extra emails to the next day.

**Stack:** Next.js 16 (UI, API, and the in-process scheduler started from `instrumentation.ts`), SQLite via `node:sqlite` (sending state only), nodemailer (SMTP) and imapflow (IMAP), Google Sheets API with a service account, and OpenAI-compatible free LLMs.

## Where things live

| Path | What |
|---|---|
| `lib/sheets.ts`, `lib/sheetSchema.ts` | Sheet I/O. Columns are found by header name, and a Lead's identity is Website + Contact. |
| `lib/sheetSync.ts` | Durable queue for checkbox writes. These are retried if Sheets is down. |
| `lib/campaigns.ts` | Drafting, rejections, confirming, the equal split across Mailboxes, scheduling, manual follow-ups. |
| `lib/sender.ts` | Sends due emails: one per Mailbox per 15 s tick. Covers retries, bounces and auth errors, and moves anything over a Mailbox's Hard cap to the next day. |
| `lib/dailyLimit.ts`, `lib/schedule.ts` | Daily limit (warning), Hard cap and Follow-up share per Mailbox, Pakistan-time days, the sending window (pure rules in `schedule.ts`). |
| `lib/replies.ts`, `lib/inboundDetect.ts` | IMAP inbound: Replies, bounces, out-of-office, same-domain flags. |
| `lib/followups.ts` | Follow-up module: Line-up (eligibility, Fit order, manual moves, removal), daily preparation, confirmation into the sending window, expiry. |
| `lib/settings.ts` | Follow-up prompt and sending window (SQLite `settings`). |
| `lib/prompts.ts`, `lib/llm.ts` | Prompts (copywriting rules, 4-step / Example email / Model emails) and the provider fallback chain. |

## One-time setup (≈30 min)

1. **Google service account**
   1. Go to console.cloud.google.com → create a project.
   2. Enable the **Google Sheets API**.
   3. Go to IAM → Service accounts → create one, then Keys → add a JSON key.
   4. Share the Lead Engine sheet with the service account's `client_email` as **Editor**.
2. **LLM keys (free).** Add at least one. The app tries them in this order, and each provider's models left to right (comma lists in `*_MODELS`). A model that returns 429/503 is skipped for a couple of minutes, and one that returns 403/404 (promo ended) is skipped for 6 hours.
   - platform.experientiallabs.ai → `EXPERIENTIAL_LABS_API_KEY`, default `gpt-6-luna:free`. The app forces `:free` on every model so it can never bill credits; set `EXPERIENTIAL_LABS_ALLOW_PAID=1` to lift that. Free promos change often: `GET https://api.experientiallabs.ai/v1/models` with your key lists the models, and a `403 model_not_granted` means that one isn't free for you.
   - aistudio.google.com → `GEMINI_API_KEY`, default `gemini-3.5-flash-lite,gemini-4-hydrogen`. Google may use free-tier prompts for training, so it comes second.
   - console.groq.com → `GROQ_API_KEY`, default `qwen/qwen3.8-27b,openai/gpt-oss-120b`.
   - OpenRouter, NVIDIA and a custom OpenAI-compatible endpoint are also supported (see `.env.example`).
3. **Mailboxes.** You add these in the app (**Mailboxes → Connect**):
   - **Hostinger** (`maaz@synconnekt.com`): use the "hostinger" preset and the mailbox password. Leave "Copy to Sent" on.
   - **Gmail** (`maazahmad2404@gmail.com`): turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords. Use the "gmail" preset. Free Gmail is capped at 500 emails a day, so keep cold volume low.

## Run locally

```bash
cp .env.example .env.local   # fill APP_SECRET, SHEET_ID, GOOGLE_SERVICE_ACCOUNT_FILE (path to the JSON), an LLM key. Next.js reads env from outreach-app/, not the repo root.
npm install
npm run dev                  # http://localhost:3000
npm test                     # unit + end-to-end flow tests (local SMTP server)
```

Only one running instance should own the scheduler. If you run a second copy against the same mailboxes, start it with `DISABLE_SCHEDULER=1`.

## Deploy: Azure for Students VM (free, no card)

Why Azure: Google Cloud and Oracle need a card, and the free PaaS tiers (Render, Hugging Face, Railway) block SMTP or sleep. See `../docs/adr/0002-azure-for-students-vm.md`.

1. **Sign up** at azure.microsoft.com/free/students with your university email. No card is needed. You get $100 credit plus 12 months of free B-series VM hours, renewable each year while you're a student.
2. **Log in once.** The Azure CLI is installed. Open a new terminal and run `az login`, which opens a browser.
3. **Create the VM.** Run `bash outreach-app/deploy/azure/provision.sh`.
   - It tries free sizes (B2ats v2, B1s, B2pts v2) across regions until the student policy allows one.
   - It creates an SSH key at `~/.ssh/outreach_azure`.
   - First boot installs Node 24, 2 GB swap, a systemd service and a nightly backup cron (03:00, 14 kept in `/var/lib/outreach/backups`).
   - Only SSH (key-only) is open on the VM.
4. **Deploy and update.** Run `bash outreach-app/deploy/azure/deploy.sh` each time.
   - It uploads the source plus `.env.local` (paths rewritten for the server) and the service-account key.
   - It builds on the VM, swaps in the new version and restarts it.
   - The SQLite data in `/var/lib/outreach` is never touched.
5. **Public address (one-time).** `bash outreach-app/deploy/azure/public.sh` gives the VM a free Azure DNS name (`https://outreach-<random>.<region>.cloudapp.azure.com`).
   - Caddy terminates HTTPS (Let's Encrypt) and asks for a browser login (bcrypt basic auth) before anything reaches the app, which still listens only on the VM's localhost.
   - The URL and login are saved to `deploy/azure/.login` (git-ignored). Re-run with `NEW_PASSWORD=1` to rotate the password.
6. **Use it.** Open that URL on any device. The SSH tunnel (`open.cmd` / `open.sh`, http://localhost:3100) still works as a fallback; `open.sh logs` follows the logs.

**Once the VM is live, it owns sending.** Run any local copy with `DISABLE_SCHEDULER=1` so two schedulers never use the same mailboxes.

The Docker files (`Dockerfile`, `deploy/docker-compose.yml`, `.github/workflows/outreach-app.yml`) are kept for any Docker host, but the Azure scripts don't use them.

## Switching over from the old outbox (`../outreach/app`)

1. Let its queue drain, or pause it, and stop `server.py`. The new app sends from the same Hostinger mailbox, so both must never run at once.
2. Don't backfill anything. The sheet's `email_sent` ticks are the record, and replies to old emails are still matched by sender address.

## Behaviour worth knowing

- **Draft rejections:**
  - no valid address in "Email (person)"
  - `email_sent` already ticked
  - on the Suppression list
  - already in a campaign
- **Sending:**
  - One email per Mailbox per tick.
  - Connection errors and 4xx responses retry after 5 min, then 30 min, then the email is marked `failed`.
  - A 5xx at RCPT is a bounce: it is suppressed and never retried.
  - A login failure puts the Mailbox in `error` and pauses only its emails. Use **Test & re-enable** on Mailboxes, or **Reassign** on the campaign.
- **Crashes:** an email interrupted mid-send is marked `failed` and is not resent. Check the Sent folder before you retry it.
- **Replies:**
  - The first inbox poll looks back 14 days.
  - A message from an address we emailed (checked in the app's own history first, then the sheet's `email_sent` across all tabs) is a Reply. It ticks `email_reply` and cancels pending follow-ups.
  - A reply is also matched by its thread headers (`In-Reply-To` / `References` against the `Message-ID` we stored), so a person answering from a different address or domain still counts.
  - Out-of-office replies tick nothing.
  - Not-interested replies and bounces are added to the Suppression list.
  - A message from another person at the same company domain is flagged for review.
- **Pages:** Overview at `/` (KPIs, active campaigns, what needs attention, mailbox usage today); Leads at `/leads`. Sidebar badges count drafts, follow-ups and replies waiting; the health chip at its foot lists problems. Light/dark theme follows the system, with a toggle.
- **Deleting Leads** (Leads page, select → Delete): rows are copied to a `Deleted leads` tab (with the source tab and time) and then removed from the sheet. Their unsent emails are cancelled; sent history stays. **Discard all** on a campaign's Drafts removes every Draft.
- **Sheet writes:** when the sheet changes, the app re-reads the header and finds the row by Website + Contact, so sorting or inserting rows in the sheet is safe.
