# Run on a free Google Cloud e2-micro behind Cloudflare Tunnel, not serverless

> **Superseded by [0002](0002-azure-for-students-vm.md)** (2026-11-21): GCP billing rejected the card.

The app must be always-on at zero cost, poll IMAP every minute or two, and run a per-minute send scheduler. We run one Docker container (Next.js + SQLite) on a Google Cloud Always Free e2-micro (us-central1), exposed only through Cloudflare Tunnel with Cloudflare Access email-code login restricted to the owner. The image is built by GitHub Actions and pulled by the VM on push (the 1 GB VM never builds), and SQLite is backed up nightly to Google Drive.

## Considered options
- **Cloudflare Workers + D1**: free plan allows 10 ms CPU per cron run; SMTP/IMAP libraries on `cloudflare:sockets` are beta/unofficial, which forces Gmail OAuth (7-day refresh tokens for unverified "testing" apps).
- **Next.js + Supabase**: Edge Functions block port 587, have a 2 s CPU limit, IMAP on Deno unproven; free projects can pause after 7 days of inactivity.
- **Oracle Cloud Always Free**: more resources, but idle VMs (<20% CPU over 7 days, which this app is) can be reclaimed, and 2026 reports of free-tier cuts.
- **Render / Koyeb free**: sleep when idle. **Fly.io**: no free tier for new accounts.

## Consequences
- Only ~1 GB/month free egress from the VM; fine for email + single-user UI, but no heavy assets.
- If the free tier ends, the same image moves unchanged to Oracle or a ~$5 VPS.
