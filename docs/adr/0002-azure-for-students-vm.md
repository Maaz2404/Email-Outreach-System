# 0002: Host on an Azure for Students VM (supersedes 0001)

Date: 2026-11-21. Status: accepted.

## Context
ADR 0001 chose a free GCP e2-micro. GCP billing setup failed because the card was rejected, which is common for Pakistani cards. The app needs:
- one always-on process with a 15 s scheduler
- outbound SMTP on 465/587 and IMAP on 993
- a persistent disk for SQLite

Research on 2026-11-21 found:
- **Needs a card:** Oracle Always Free (refuses virtual and prepaid cards), Fly.io, Koyeb.
- **Blocks SMTP:** Render free (blocks 25/465/587 since 2025-09) and Hugging Face Spaces (allows only 80/443/8080).
- **Sleeps or has no persistent disk:** Render, Railway, Deno Deploy.

## Decision
Use **Azure for Students**:
- No card; verified with the university email.
- $100 credit plus 750 h/month of B1s / B2ats v2 / B2pts v2 for 12 months, renewable while a student.
- Azure blocks only port 25 outbound.

The app runs as a plain systemd service with Node 24, not Docker. It is built on the VM, so nothing platform-specific comes from Windows. It listens on 127.0.0.1 only and is reached through an SSH tunnel (`deploy/azure/open.sh`). That removes the need for a domain, Cloudflare Tunnel and Access.

## Consequences
- Student verification can reject some universities. The fallback is self-hosting on the owner's PC; mail ports were verified open from the home ISP on 2026-11-21.
- Opening the UI needs the tunnel script, which works on a laptop. A phone would need Tailscale later.
- When student status ends, move to a paid B1s (about $8/month) or another host. The Docker files are still there.
