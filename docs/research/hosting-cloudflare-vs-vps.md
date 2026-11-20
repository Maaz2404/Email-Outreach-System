# Hosting a single-user cold-email app: Cloudflare vs Supabase vs VPS

Researched 2026-11-19. "(unverified)" = background knowledge or secondary source, not a primary doc fetched today. Re-check before committing.

## VERDICT (ranked, simplest to build and run for one user)

1. **One small VPS, one Node or Python process + SQLite (~$4-7/mo).** Simplest. Real TCP means nodemailer, imapflow (IDLE or polling) and node-cron/APScheduler work as documented. No CPU-ms limits, no 50-query caps, no port blocks (465/587/993 outbound are normally open; port 25 often is not). Biggest gotcha: you operate it (TLS/reverse proxy, SQLite backups, patching, a login layer such as Caddy basic auth or Cloudflare Access via Tunnel) and the provider's outbound mail-port policy.
2. **Cloudflare Workers (not Pages) + D1 + Hono/HTMX or small SPA, Workers Paid $5/mo.** Feasible, but SMTP/IMAP over raw sockets is the risk. Biggest gotcha: the Free plan cannot run the scheduler (10 ms CPU per Cron Trigger); Paid gives 30 s CPU per sub-hourly cron run, plenty. Prefer HTTP APIs (Gmail API, Hostinger Mail API + `message.received` webhook) over IMAP. Cloudflare Access (free, up to 50 users, email OTP) gives the login with no auth code.
3. **Next.js (Vercel/Cloudflare) + Supabase (pg_cron + Edge Functions).** Most moving parts for this job. Biggest gotcha: **Supabase Edge Functions block outbound ports 25 and 587**, so SMTP only works on 465 or via HTTP APIs; 2 s CPU cap; IMAP on Deno unproven. Free project pausing is a (small) risk.

Recommendation: if you are happy owning a box, take 1. If you want zero-ops, take 2 with Gmail API / Hostinger Mail API and no IMAP. Skip 3 unless you want Supabase for other reasons.

Monthly cost: VPS ~$4-7 (unverified, check current prices). Cloudflare Workers Paid $5 flat (D1 and Access free at this scale). Supabase + Vercel $0 on free tiers; $25 Supabase Pro if you want zero pause risk (unverified price).

---

## A. Cloudflare Workers

**Outbound TCP, `connect()` from `cloudflare:sockets`** - https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
- TLS: `secureTransport` = `off` (default) | `on` | `starttls`; `startTls()` upgrades once, after which you need new reader/writer from the returned socket.
- Port 25 blocked ("Connections to port 25 are prohibited"). 587 and 465/993 are not listed as blocked. Cloudflare IP ranges, localhost and private IPs are refused.
- Sockets cannot be created in global scope or shared across requests; create them inside `fetch()`, `scheduled()`, `queue()` or `alarm()`.
- Open sockets count toward the 6 simultaneous open connections per invocation limit, so poll mailboxes in groups of at most 6.

**node:net / node:tls under nodejs_compat** - https://developers.cloudflare.com/workers/runtime-apis/nodejs/net/
- `net.Socket` client connections are supported (built on `cloudflare:sockets`); `net.Server` is not; `tls` is only partially supported. For compatibility_date >= 2026-08-04 nodejs_compat is on by default; earlier dates need the flag.
- **nodemailer**: no official Workers support. Commentary says its SMTP transport relies on `net.createConnection()` and it imports built-ins without the `node:` prefix (https://github.com/nodemailer/nodemailer/issues/1621). Treat as unreliable; use a Workers-native lib.
- **worker-mailer** (zou-yu): SMTP client on TCP sockets, zero deps, plain/login/CRAM-MD5, text+HTML, needs nodejs_compat, npm `beta` tag, small project (~58 stars at last index). https://socket.dev/npm/package/worker-mailer. Forks: `@ribassu/worker-mailer`, `@ryyr/worker-mailer`, `@tolbel/cf-mailer`. Use 465 or 587. Check it lets you set Message-ID / In-Reply-To / References (needed for threaded follow-ups).
- **imapflow**: the 2.x ESM build runs on Workers with nodejs_compat. Newer releases document a sockets transport: `import { connect } from 'cloudflare:sockets'; import { ImapFlow, createSocketsTransport } from 'imapflow'`, `secure: true`, port 993. Release notes claim implicit TLS, STARTTLS, cleartext and IDLE work; an older note says STARTTLS upgrade failed. https://cdn.jsdelivr.net/npm/imapflow@2.9.1/README.md, https://socket.dev/npm/package/imapflow/overview/2.5.9. Not an official Cloudflare claim: spike it against Hostinger and Gmail first. Use poll-and-disconnect, not IDLE.

**Limits** - https://developers.cloudflare.com/workers/platform/limits/ , https://developers.cloudflare.com/workers/platform/pricing/

| Limit | Free | Paid ($5/mo min) |
|---|---|---|
| CPU per HTTP request | 10 ms | 5 min (default 30 s) |
| CPU per Cron Trigger | 10 ms | 30 s (interval < 1 h); 15 min (>= 1 h) |
| Subrequests per invocation | 50 | 10,000 (up to 10M) |
| Cron Triggers per account | 5 | 250 |
| Open connections per invocation | 6 | 6 |
| Memory | 128 MB | 128 MB |
| Requests | 100k/day | 10M/mo included |

- Network waiting (SMTP/IMAP/fetch) is not CPU time; TLS handshakes and MIME building are. A minute-cron sending ~10 emails fits 30 s CPU on Paid, not 10 ms on Free.
- Cron every minute (`* * * * *`) is supported (unverified on the cron docs page; standard usage).
- Durable Objects: Free (SQLite-backed only, 100k req/day) and Paid. Alarms give per-object timers, not needed for one cron. An open socket can keep a DO in memory and bill duration for up to 15 min.
- Queues: Free 10,000 ops/day, 24 h retention; Paid 1M ops/mo included, up to 14 days retention. Useful to fan out one message per send job with retries.

**Google service-account JWT**: yes. Workers WebCrypto supports RSASSA-PKCS1-v1_5 with SHA-256 (RS256). Import the PEM as PKCS#8, sign `b64url(header).b64url(claims)`, POST to `https://oauth2.googleapis.com/token`, call Sheets REST via `fetch`. `jose` also works. (Standard WebCrypto capability, not re-fetched today; a 20-line test confirms.) Share the Sheet with the service-account email.

## B. Next.js on Cloudflare vs simpler stack
- Cloudflare's guide (https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) now recommends **Workers** with **vinext (beta)** as default, keeps the **OpenNext adapter** for existing apps, and mentions Pages only for static exports. Do not start a new app on Pages (Pages Functions cannot host Cron Triggers: unverified, widely known).
- OpenNext Cloudflare adapter (https://opennext.js.org/cloudflare): Next 16 and latest 15 supported; uses the Node.js runtime on Workers; docs show a "0.6 to 1.0.0-beta" migration guide (maturity: beta-ish, my inference); Windows not guaranteed (use WSL/CI); Node middleware (`proxy.ts`) experimental; gzip Worker size limit 3 MiB Free / 10 MiB Paid. You must also export a custom `scheduled` handler alongside the generated worker.
- For one user, **Hono + server-rendered HTML/HTMX**, or a Vite SPA on Workers static assets + Hono API, is simpler: tiny bundle, `fetch` and `scheduled` in one file, no adapter.

## C. Storage and Supabase
- **D1** (https://developers.cloudflare.com/d1/platform/limits/, https://developers.cloudflare.com/d1/platform/pricing/): Free 500 MB per DB, 5 GB per account, 5M rows read/day, 100k rows written/day, 50 queries per Worker invocation (`db.batch()` counts as one). Paid: 10 GB per DB, 1,000 queries per invocation. Ample for one user; use batches.
- **KV**: eventually consistent, poor for per-mailbox daily counters; use D1 (unverified, general knowledge).
- **Supabase Free** (https://supabase.com/pricing.md): 500 MB DB, 500k Edge Function invocations/mo, 50k MAU, 5 GB egress, 2 active projects, pauses after 1 week of inactivity.
  - Pausing: the FAQ (https://supabase.com/kb/faqs/platform/free-project-pausing) says live API calls from your app and dashboard access count as activity; "a small number of daily requests is typically enough" but not guaranteed. A per-minute pg_cron job plus app traffic should prevent it. Docs disagree on restore window (90 days vs 1 year).
  - **Edge Functions** (https://supabase.com/docs/guides/functions/limits): 2 s CPU per request, 256 MB, 150 s wall clock Free (400 s paid), **outgoing ports 25 and 587 blocked**. 465 and HTTP APIs are fine; 993 not listed as blocked but IMAP on Deno is unproven.
  - **pg_cron** (https://supabase.com/docs/guides/cron): every second to yearly; keep <= 8 concurrent jobs, each <= 10 min. A job can invoke an Edge Function over HTTP (page does not name pg_net; pg_net is the usual mechanism, unverified). Per-minute is fine; per-mailbox caps can live in SQL.
  - **Supabase Auth** for one user: works (disable public signups). Cloudflare Access is less code if you are on Cloudflare.

## D. Cloudflare Access (login)
- Free Zero Trust plan: Access for up to 50 users, one-time PIN by email included (https://www.cloudflare.com/en-gb/products/zero-trust/access, found via search; page text not fetched). Users not matching an Allow policy never receive the PIN email.
- Gotcha (https://developers.cloudflare.com/cloudflare-one/policies/access/): an Allow rule on Login Methods = One-time PIN alone admits anyone. Use an explicit Emails Include rule for your one address.
- OTP users have no IdP groups; use email rules. Validate the `Cf-Access-Jwt-Assertion` header in the Worker. Exempt webhook paths (e.g. Hostinger `message.received`) with Bypass/Service Auth and check a shared secret instead.
- Custom domain on Cloudflare recommended. Also works in front of a VPS via Cloudflare Tunnel.

## E. Per-option notes

**1. Workers + D1 (+ Hono)**
- Send: worker-mailer over 465/587, or Gmail API. Hostinger Mail API cannot set Message-ID or custom headers and `inReplyTo` takes `{uid, folder}`, so use SMTP for Hostinger when you need header control for threading.
- Replies/bounces: Hostinger `message.received` webhook into a Worker route (no polling), Gmail API `history.list` polling, imapflow over sockets as fallback.
- Scheduler: Cron `* * * * *` (Paid) picks due rows within per-mailbox caps tracked in D1; optionally enqueue to Queues.
- Cost $5/mo. Gotchas: Free CPU limit; young SMTP/IMAP libs (spike early).

**2. Next.js + Supabase**
- Frontend on Vercel or Cloudflare; Supabase Postgres; pg_cron every minute -> HTTP call to an Edge Function that sends mail via 465 or HTTP APIs.
- Cost $0 on free tiers. Gotchas: ports 25/587 blocked, 2 s CPU, IMAP unproven, secrets in several places, Vercel Hobby cron limits (unverified, reportedly daily only, so use pg_cron).

**3. VPS + SQLite**
- Node: nodemailer + imapflow (IDLE or 1-5 min poll) + node-cron + better-sqlite3 + google-auth-library/googleapis. Python: aiosmtplib, aioimaplib, APScheduler, gspread, FastAPI.
- systemd or Docker, Caddy for HTTPS, Litestream or `sqlite3 .backup` to object storage.
- Cost ~$4-7/mo. Gotchas: ops, backups, outbound mail-port policy. Least surprising option; IMAP polling is trivial.

## Verify before building
- imapflow sockets transport and worker-mailer against real Hostinger and Gmail servers (one-afternoon spike).
- Cron docs page (1-minute interval) and DO/Queues pricing at current date.
- VPS prices; Hostinger SMTP/IMAP hosts (smtp.hostinger.com 465/587, imap.hostinger.com 993: general knowledge, not fetched).
- Personal Gmail sending needs OAuth refresh token; service-account domain-wide delegation works only on Workspace.
