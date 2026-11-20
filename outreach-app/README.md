# Outreach app

Single-user cold-email tool for the Lead Engine sheet. Scope: `../docs/scope.md`. Terms: `../GLOSSARY.md`. Hosting decision: `../docs/adr/0001-free-gcp-vm-behind-cloudflare-tunnel.md`.

**Flow:** Leads (live from the sheet) → select → **Draft** into a Campaign (free LLM + the Campaign's Drafting brief) → review → **Confirm** → **Schedule** (random intervals in a period, split equally across the Campaign's Mailboxes) → sent → replies picked up over IMAP, categorised, and ticked on the sheet.

**Stack:** Next.js 16 (UI, API, and the in-process scheduler started from `instrumentation.ts`), SQLite via `node:sqlite` (sending state only), nodemailer (SMTP) and imapflow (IMAP), Google Sheets API with a service account, and OpenAI-compatible free LLMs.

## Where things live

| Path | What |
|---|---|
| `lib/sheets.ts`, `lib/sheetSchema.ts` | Sheet I/O. Columns are found by header name, and a Lead's identity is Website + Contact. |
| `lib/sheetSync.ts` | Durable queue for checkbox writes. These are retried if Sheets is down. |
| `lib/campaigns.ts` | Drafting, rejections, confirming, the equal split across Mailboxes, scheduling, manual follow-ups. |
| `lib/sender.ts` | Sends due emails: one per Mailbox per 15 s tick. Covers retries, bounces and auth errors. |
| `lib/replies.ts`, `lib/inboundDetect.ts` | IMAP inbound: Replies, bounces, out-of-office, same-domain flags. |
| `lib/followups.ts` | Automatic follow-ups. Built, but **not exposed in the UI** (`campaigns.auto_followups`). |
| `lib/prompts.ts`, `lib/llm.ts` | Prompts (copywriting rules, 4-step / Example email / Model emails) and the provider fallback chain. |

## One-time setup (≈30 min)

1. **Google service account**
   1. Go to console.cloud.google.com → create a project.
   2. Enable the **Google Sheets API**.
   3. Go to IAM → Service accounts → create one, then Keys → add a JSON key.
   4. Share the Lead Engine sheet with the service account's `client_email` as **Editor**.
2. **LLM keys (free).** Add at least one; the app tries them in this order:
   - build.nvidia.com → `NVIDIA_API_KEY`
   - console.groq.com → `GROQ_API_KEY`
   - openrouter.ai → `OPENROUTER_API_KEY`
3. **Mailboxes.** You add these in the app (**Mailboxes → Connect**):
   - **Hostinger** (`maaz@synconnekt.com`): use the "hostinger" preset and the mailbox password. Leave "Copy to Sent" on.
   - **Gmail** (`maazahmad2404@gmail.com`): turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords. Use the "gmail" preset. Free Gmail is capped at 500 emails a day, so keep cold volume low.

## Run locally

```bash
cp .env.example .env.local   # fill APP_SECRET, SHEET_ID, GOOGLE_SERVICE_ACCOUNT_FILE (path to the JSON), an LLM key
npm install
npm run dev                  # http://localhost:3000
npm test                     # unit + end-to-end flow tests (local SMTP server)
```

Only one running instance should own the scheduler. If you run a second copy against the same mailboxes, start it with `DISABLE_SCHEDULER=1`.

## Deploy: free Google Cloud e2-micro + Cloudflare Tunnel

1. **VM.** Compute Engine → create instance:
   - **e2-micro**, region **us-central1** (or us-west1 / us-east1; only these are free).
   - Debian 12, 30 GB *standard* persistent disk.
   - No HTTP/HTTPS firewall rules are needed.

   Then SSH in and run:
   ```bash
   curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER   # log out/in after this
   sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   mkdir -p ~/outreach/data
   ```
   Copy `deploy/docker-compose.yml` to `~/outreach/` and put a filled-in `.env` (from `.env.example`) next to it.
   - Set `DATA_DIR=/data`.
   - Paste the service-account JSON on one line as `GOOGLE_SERVICE_ACCOUNT_JSON=...`.
   - Add `GHCR_OWNER=<your GitHub username, lower-case>`.
   - Add `TUNNEL_TOKEN=<from step 2>`.

   Fix ownership of the data folder: `sudo chown -R 1000:1000 ~/outreach/data`.

   If the image is private, run `docker login ghcr.io` with a GitHub token that has `read:packages`.
2. **Cloudflare Tunnel.** This needs a domain whose DNS is on Cloudflare.
   1. Go to one.dash.cloudflare.com → Networks → Tunnels → **Create tunnel** (cloudflared) and copy the token into `TUNNEL_TOKEN`.
   2. Add a public hostname such as `outreach.yourdomain.com`, with service `http://app:3000`.
3. **Cloudflare Access (login).**
   1. Go to Zero Trust → Access → Applications → **Add a self-hosted app** for that hostname.
   2. Add a policy: **Allow**, Include → **Emails** → your address only.
   3. Turn on the One-time PIN login method.
   4. Don't use an "Everyone" rule.
4. **GitHub auto-deploy.**
   1. Push this repo to GitHub.
   2. Add repo secrets: `VM_HOST` (the VM's external IP), `VM_USER`, `VM_SSH_KEY` (a private key whose public key is in the VM's `~/.ssh/authorized_keys`).
   3. Every push to `main` that touches `outreach-app/` runs `.github/workflows/outreach-app.yml`. It runs the tests, builds the image on GitHub (never on the VM), pushes it to GHCR, then the VM runs `docker compose pull && up -d`.
   4. For the first deploy, run the workflow manually (Actions → outreach-app → Run workflow).
5. **Nightly backup.** Run `crontab -e` and add:
   ```
   0 3 * * * cd ~/outreach && docker compose exec -T app node scripts/backup.mjs >> backup.log 2>&1
   ```
   This keeps 14 daily snapshots in `~/outreach/data/backups`. To copy them off the VM as well, install `rclone`, run `rclone config` with your Google account, and append `&& rclone copy data/backups gdrive:outreach-backups`.

Useful commands on the VM:
- `docker compose logs -f app` shows send, IMAP and scheduler logs.
- `docker compose restart app`.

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
  - Out-of-office replies tick nothing.
  - Not-interested replies and bounces are added to the Suppression list.
  - A message from another person at the same company domain is flagged for review.
- **Sheet writes:** when the sheet changes, the app re-reads the header and finds the row by Website + Contact, so sorting or inserting rows in the sheet is safe.
