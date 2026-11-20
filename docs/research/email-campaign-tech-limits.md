# Email campaign tool: technical limits and possibilities

Researched 2026-11-18. Primary sources preferred. Items marked **[unverified]** come from vendor blogs, memory, or conflicting sources; recheck before relying on them.

## Implications for scope

**Easy (do it)**
- Universal transport = plain SMTP send (465/587) + IMAP poll. Works for Hostinger, Gmail/Workspace (app password) and any other mailbox. One code path; stdlib `smtplib`/`imaplib`, optionally `imap-tools`.
- Hostinger's own Mail API can read mail (list/search/get) and has a `message.received` webhook, so reply detection for Hostinger mailboxes works without IMAP.
- Reliable stats: sent, bounced (hard/soft), replied, positive reply (manual or LLM label), unsubscribed. Compute from IMAP, not pixels.
- Google Sheet as source of truth with one-way import into SQLite; write back only a few app-owned columns. Quotas are generous for one user.
- Scheduling over a time window with random jitter, per-mailbox daily caps, send windows: pure app logic.
- Phone notifications via Telegram bot or ntfy.sh: about 10 lines of code, free.
- Free LLM drafting via OpenAI-compatible endpoints (Groq, OpenRouter `:free`, NVIDIA build, Mistral, Gemini) with a fallback chain.
- Hosting: a small VPS (about EUR 5-7/mo) running one process + SQLite.

**Possible with effort**
- Gmail API OAuth (only if app passwords are unavailable): works for one user, but see the 7-day refresh-token trap in Testing mode; reading mail needs restricted scopes.
- Proper threading of follow-ups (needs raw SMTP; Hostinger HTTP API cannot set References/custom headers).
- `List-Unsubscribe` / one-click unsubscribe headers: needs raw SMTP plus a public HTTPS endpoint.
- Bounce (DSN) and OOO parsing: stdlib `email` is enough, but needs rules and tests.
- Two-way sheet sync: feasible, but conflict handling is the cost. Prefer a column-ownership split.
- DIY warmup between own mailboxes: cheap to build, low value (section 10).
- Gmail push (Pub/Sub watch): needs GCP project, public HTTPS endpoint, daily renewal. Not worth it versus 1-2 min IMAP polling.

**Not possible / not advisable**
- Official LinkedIn API for connection requests/DMs for individuals: does not exist. Keep manual status checkboxes (sheet cols U-W).
- Reliable open tracking: not achievable (Apple MPP, Gmail proxy). Skip.
- Heavy cold email through Hostinger Email: Hostinger permits only "legal, solicited emails" and may block mailboxes for non-opt-in mail. Real account risk; keep volume low (section 1).
- Render free tier with SQLite: filesystem wiped on spin-down; scheduler would sleep.
- Assuming free-LLM privacy: Gemini free and Mistral Experiment may train on prompts; do not send sensitive lead data.

---

## 1. Hostinger Mail API and Hostinger Email

The Mail API is separate from the main Hostinger API: own token from "Agentic Mail -> API access" in the email domain sidebar (hPanel API tokens do not work). Base `https://api.mail.hostinger.com/api/v1/`, Bearer auth, JSON. A token is tied to one email order, all or selected mailboxes.
Sources: https://docs.hostinger.com/emails/mail-api.md , index https://docs.hostinger.com/llms.txt , OpenAPI https://api.mail.hostinger.com/openapi/openapi.json

Endpoint groups: Account (mailbox resource IDs), Folders, **Messages** (list, search, get, get source, get text, attachment download, flags, move, delete), **Send**, **Webhooks**, Quota, Feedback.

- Inbox reading for reply detection: **yes**. `GET .../folders/{folder}/messages` (`page`, `perPage` max 100, `sort` = `uid|date|size`, default `-uid`); `POST .../messages/search`; "get message source" returns raw RFC 822, so you can parse In-Reply-To/References/Auto-Submitted yourself.
- Webhooks: create/list/get/update/delete/regenerate-secret/test. Only event in spec: `message.received`. Delivery = HTTPS POST with `Authorization: Bearer <secret>`. Payload body is not documented in what I read; test it. Needs a public HTTPS URL.
- Send: `POST /api/v1/mailboxes/{id}/send`. Body: `to/cc/bcc`, `displayName`, `subject`, `text`, `html`, `attachments`, `inReplyTo {uid, folder}` (a message UID in your mailbox, not a Message-ID string), `forwardOf`. **No `headers` field, no `references` field**; server copies Message-Id/References from the source message when `inReplyTo` is set. Returns `204` ("dispatched within a few seconds"), a copy lands in Sent. **Delivery failures after acceptance are not reported and no Message-ID is returned**, so find the Sent copy to learn the Message-ID/UID, and read bounces from INBOX.
- Consequence: no `List-Unsubscribe` via the HTTP API. Use SMTP if you want those headers or exact threading control.
- Rate limit: 429 on bursts; repeated violation can IP-block you; no numbers published. https://docs.hostinger.com/api-reference/overview

**SMTP/IMAP**: `smtp.hostinger.com` 465 SSL/TLS; `imap.hostinger.com` 993 SSL/TLS; `pop.hostinger.com` 995. Username = full address; app password if 2FA is on. 587 STARTTLS is reported by third parties **[unverified]**. Older Titan mailboxes may use `smtp.titan.email`/`imap.titan.email`. Source: https://docs.hostinger.com/emails/setup-devices.md

**Sending limits** (per mailbox, rolling 24 h): Business Starter **1,000/day**, Business Premium **3,000/day**; inbound and outbound counted separately; no hourly figure in the current article; Hostinger says limits can change without notice. https://www.hostinger.com/support/4625828-parameters-and-limits-of-hostinger-email . Older Titan tables listed 50-300/hour and cPanel 200/hour (https://hostinger.com/support/6550582-parameters-and-limits-of-hostinger-cpanel-email), so confirm in hPanel. These are ceilings far above safe cold volume.

**ToS / cold email**: support article "Can I send mass mail": unsolicited email = "emails sent to people who did not opt in", prohibited; "Hostinger Email supports sending legal, solicited emails within your plan's sending limits"; they monitor and may block mailboxes; large campaigns should use Hostinger Reach. Cold B2B outreach is a gray zone; keep volume low and complaints near zero, honour opt-outs immediately, and avoid putting the only business mailbox at risk. https://www.hostinger.com/support/1583510-can-i-send-mass-mail

## 2. Gmail / Google Workspace

**Auth options**
- *SMTP/IMAP + app password*: needs 2-Step Verification; `smtp.gmail.com` 465/587, `imap.gmail.com` 993. Simplest; no token expiry. Workspace admins can disable app passwords/IMAP, and some blogs claim Google is pushing OAuth-only **[conflicting, unverified]** (https://serversmtp.com/smtp-gmail-configuration/). Test on the real account.
- *Gmail API + OAuth*: `gmail.send` = **sensitive**; `gmail.readonly`, `gmail.modify`, `gmail.metadata` = **restricted** (verification plus security assessment if you serve other users). https://developers.google.com/workspace/gmail/api/auth/scopes
- Unverified personal-use app: works for the owner (add self as test user). **With External user type in "Testing" status, refresh tokens expire after 7 days.** Other expiry causes: 6 months unused, password change with Gmail scopes, revoked access, 100 tokens per client. https://developers.google.com/identity/protocols/oauth2#expiration . Workaround: set publishing status to "In production" while staying unverified (personal use; "unverified app" warning and a 100-user cap) **[confirm in console]**; or an Internal app on Workspace.
- Recommendation: app password over IMAP/SMTP; use the API only if blocked.

**Sending limits**
- Free Gmail: 500 emails/day or 500 recipients per message; lockout 1-24 h. https://support.google.com/mail/answer/22839
- Paid Workspace: 2,000 messages/user/day (1,500 mail merge); 10,000 total recipients/day; 3,000 unique recipients/day (up to 2,000 external); SMTP-client messages max 100 recipients; trial accounts 500/day. Limits can change without notice. https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace
- Hard caps only; deliverability-safe volume is far lower (section 4).

**Reply detection**
| Method | Setup | Latency | Notes |
|---|---|---|---|
| IMAP poll (60-120 s) | none | 1-2 min | Simplest, universal. Recommended. |
| IMAP IDLE | none | seconds | Long-lived connection per mailbox, needs reconnect logic; `imap-tools` has `mailbox.idle`. |
| Gmail `users.watch` + Pub/Sub | GCP project, topic, push endpoint or pull sub | seconds | `watch` expires after 7 days (renew daily); 1 notification/sec/user; can be dropped, so also poll `history.list`. https://developers.google.com/workspace/gmail/api/guides/push |

## 3. Generic multi-provider approach

- **SMTP send + IMAP poll is the simplest universal option.** Keep HTTP drivers (Hostinger Mail API, Gmail API) as optional adapters behind one interface: `send(msg)` and `fetch_new(since_uid)`.
- Libraries: `imap-tools` (Apache-2.0, no deps, Python 3.8+, IDLE, search builder, UID fetch): https://github.com/ikvk/imap_tools . Stdlib is enough otherwise: `smtplib`, `imaplib`, `email.message.EmailMessage`, `email.utils.make_msgid(domain=...)`.
- **Threading**: generate your own `Message-ID` and store it. Follow-up headers: `In-Reply-To: <parent id>`, `References: <root id> ... <parent id>`, subject `Re: <original>`. Match incoming replies on `In-Reply-To`/`References` against stored IDs first; fallback sender address + subject. With the Hostinger HTTP API you cannot set these; use SMTP for follow-ups.
- **Bounces**: DSN = `multipart/report; report-type=delivery-status` (RFC 3464). Parse the `message/delivery-status` part: `Action: failed`, `Status: 5.x.x` (hard) vs `4.x.x` (soft), `Final-Recipient`, original headers/Message-ID to map to the lead. Sender usually `mailer-daemon@`/`postmaster@`. Suppress on 5.1.1 (no such user). **[Format from RFC knowledge; test with real bounces.]**
- **Auto-replies/OOO**: `Auto-Submitted: auto-replied` or any value other than `no` (RFC 3834), plus `X-Autoreply`, `X-Auto-Response-Suppress`, `Precedence: auto_reply|bulk|junk`, subject heuristics. Exclude from reply rate; optionally postpone the follow-up. Also detect "stop/unsubscribe" replies and suppress.

## 4. Deliverability rules

Google email sender guidelines (since Feb 2024). https://support.google.com/a/answer/81126
- **All senders (applies at <5,000/day):** SPF or DKIM, valid PTR, TLS, spam rate in Postmaster Tools below 0.3% (aim below 0.1%), RFC 5322 format, no spoofed Gmail From.
- **Bulk senders only (>5,000/day to Gmail):** SPF and DKIM and DMARC (policy may be `none`), From-domain alignment, one-click unsubscribe (`List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, RFC 8058) for marketing/subscribed mail with a visible unsubscribe link.
- In practice: still configure SPF + DKIM + DMARC (`p=none` to start) on every sending domain; add a plain-text opt-out line in the body. Stricter enforcement from Nov 2025 is reported by vendor blogs **[unverified]**.
- Safe volume (vendor consensus, wide spread **[unverified]**): new mailbox 5-10/day rising to 25-40 over 3-4 weeks; mature 30-50/day; some say 15-30 for Workspace; Smartlead says 100-150 when fully warmed; max ~500/day per domain. Follow-ups count toward the cap. https://smartlead.ai/blog/how-many-cold-emails-per-day , https://snov.io/knowledgebase/how-to-scale-email-sending-volume/ , https://leadhaste.com/blog/google-workspace-cold-email-limits-2026
- Jitter: no authoritative data found. Practical default: uniform random 2-8 min between sends per mailbox, business hours in the recipient's timezone, staggered across mailboxes.
- Use a dedicated sending domain (not the main brand domain) so a reputation hit is contained; owner sends from synconnekt.com, confirm that is dedicated.

## 5. Tracking

- Open pixel: unreliable. Apple Mail Privacy Protection pre-fetches images through a proxy so opens fire without reading; vendors put Apple at roughly 50-75% of measured opens and MPP inflation at 15-20 points **[vendor claims]**; Gmail's image proxy caches and prefetches, hiding repeat opens and location. https://instantly.ai/blog/email-open-tracking-how-it-works-accuracy-rates-and-why-your-open-metrics-may-be-wrong , https://www.cmswire.com/digital-marketing/did-apple-and-gmail-break-email-measurement-or-just-expose-it/
- Deliverability cost: remote images and rewritten tracking links are spam-filter signals for cold mail, and need a separate tracking domain. Plain text with no pixel and no links (or one plain link) is safest.
- Reliable stats: sent, hard bounce, soft bounce, human reply, positive reply, unsubscribe; spam complaints only in aggregate via Postmaster Tools. Reply rate = human replies / (sent - bounced), excluding auto-replies. Recommendation: no pixel, no link tracking; show per-template, per-step, per-mailbox reply and bounce rates.

## 6. Google Sheets API

- Quotas: reads 300/min/project and 60/min/user; writes 300/min/project and 60/min/user; 429 on excess, back off exponentially. https://developers.google.com/workspace/sheets/api/limits . A few hundred rows via `values.batchGet`/`batchUpdate` is trivial.
- Service account: create one, share the Sheet with its `client_email` as Editor; no refresh-token expiry. Signing the JWT (RS256) is not in the stdlib, so use `google-auth` or `cryptography` (or shell out to `openssl`). Alternative: user OAuth, with the 7-day Testing caveat from section 2.
- Sync model: Sheet is source of truth for lead data (A-T). The app owns status/tracking (S status, X email_sent, Y followup_sent, Z email_reply, plus new columns such as last_sent_at, bounce, reply_snippet). Import = read `A1:Z`, upsert into SQLite keyed by website domain + contact name (the existing dedupe rule). Write back only app-owned columns with targeted `values.batchUpdate`; re-resolve the row by key before each write because the Claude skills append rows and the owner edits from a phone. Avoid append/delete from the app. True two-way sync is fragile (no change events without Apps Script/Drive push). A status column is better than yellow highlights, though highlights can be written via `batchUpdate`.

## 7. Free LLM APIs (limits change often; check dashboards)

| Provider | Free limits | OpenAI-compatible | Data use on free tier |
|---|---|---|---|
| NVIDIA build.nvidia.com | ~40 req/min per account; phone verification; credits model not confirmed; free access said to be for development, not production **[forum/aggregator, unverified]** | Yes (`https://integrate.api.nvidia.com/v1`) | Not verified |
| Groq | Per model, org-level; e.g. gpt-oss-120b 30 RPM, 1K RPD, 8K TPM, 200K TPD (table plan label unclear); `x-ratelimit-*` headers. https://console.groq.com/docs/rate-limits | Yes | Not retrieved; see Groq "Your Data" page |
| Google Gemini API (AI Studio) | Per project, shown only in AI Studio, "not guaranteed"; vendor blogs report cuts in Dec 2025 and Flash-only free tier **[unverified]**; resets midnight PT. https://aistudio.google.com/docs/rate-limits | Partial (OpenAI-compat endpoint exists) | **Unpaid services: content used to improve Google products; human reviewers may read it.** https://aistudio.google.com/docs/terms |
| OpenRouter `:free` models | 20 req/min; 50 req/day if under $10 credits ever bought, 1,000/day at $10+. https://openrouter.ai/docs/api-reference/limits | Yes | Depends on the underlying provider per model |
| Cerebras | Free Trial reported 5 RPM, 1M tokens/day (gpt-oss-120b); one source says free tier closed to new accounts mid-2026 and merged into pay-as-you-go Oct 2026 **[conflicting]**. https://inference-docs.cerebras.ai/support/rate-limits | Yes | Unknown |
| Mistral "Experiment" | Phone verification, no card; limits in admin console; third parties say ~1 req/s, ~500K tokens/min, ~1B tokens/month **[unverified]** | Mostly (own API; OpenAI-style clients work) | **Experiment-plan data may be used for training; opt-out available.** https://help.mistral.ai/en/articles/323757-do-you-use-my-user-data-to-train-your-artificial-intelligence-models |

Design: one `llm.py` with a provider list (base_url, key, model) and fallback on 429/5xx. 20-50 drafts/day fits any single free tier.

## 8. Hosting

| Option | Cost | Notes |
|---|---|---|
| Hetzner Cloud (Regular Performance) | from EUR 5.49/mo ex-VAT (page); price rose Apr 2026 | Best value. Port 25 policy not on page; new accounts reportedly restrict 25/465 until paid history **[unverified]**, so check 465/587. https://www.hetzner.com/cloud/ |
| Hostinger VPS KVM 1 | promo ~$6.49/mo, renewal higher **[third-party]** | Handy if already a customer; third parties say port 25 open but throttled **[unverified]**. https://www.hostinger.com/pricing/vps-hosting |
| Oracle Cloud Always Free | $0 | 2 AMD micro (1 GB) or Arm A1 up to 2 OCPU/12 GB, 10 TB egress; idle instances may be reclaimed (<20% CPU/net/mem over 7 days); capacity often unavailable; **outbound port 25 blocked** by default (587/465 not stated). https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm |
| Fly.io | No free tier; $1 trial for 7 days; shared-cpu-1x 256 MB about $2.19/mo; volume $0.15/GB/mo | Fine for a tiny always-on app with a volume. https://docs.fly.io/about/pricing |
| Railway | Free plan $1/mo credit (0.5 GB, 3 services, no custom domain); Hobby $5/mo incl. $5 usage | Needs a volume for SQLite. https://railway.com/pricing |
| Render free | $0 | Spins down after 15 min idle (~1 min wake), no persistent disk, files lost on spin-down, 750 h/mo; free Postgres expires in 30 days. Unsuitable. https://render.com/docs/free |

Recommendation: Hetzner or the existing Hostinger VPS, systemd service + SQLite + nightly DB copy elsewhere. Needs always-on (scheduler + IMAP poll). If 465/587 is blocked on a host, use the Hostinger HTTP API (port 443). Add Caddy/nginx only for webhooks, unsubscribe link or a web UI.

## 9. Phone notifications

- **Telegram bot**: free; create via BotFather; `POST https://api.telegram.org/bot<token>/sendMessage` with `chat_id`, `text`; stdlib `urllib` suffices; roughly 1 msg/s per chat **[memory]**; inline buttons allow two-way actions. Best choice; ~15 min effort.
- **ntfy.sh**: free; `curl -d "msg" ntfy.sh/<long-random-topic>` (topic acts as the password), or self-host with auth; iOS/Android apps. ~5 min. https://docs.ntfy.sh/publish/
- **Pushover**: about $5 one-time per platform after a trial **[memory, unverified]**; reliable.
- **Discord webhook**: free; POST JSON to the webhook URL; needs the Discord app.
- Recommend Telegram (or ntfy) for "reply received" alerts with lead, snippet and sheet row link.

## 10. Warmup

- How it works: pools of real mailboxes exchange automated mail, rescue it from spam, mark important and auto-reply, at a rising daily volume, to build engagement history.
- Does it help? Contested. Vendors say yes; deliverability-focused sources say Gmail/Outlook now discount pool engagement, and pools can contain recycled addresses that act as spam traps. No official Google statement found. https://prospeo.io/s/does-email-warmup-work , https://hothawk.ai/blog/deliverability/how-email-warmup-works
- DIY (own mailboxes mailing each other): little to no value; a 2-3 account graph is trivially detectable and is not real recipients. The valuable part is a slow ramp with real, low-complaint sends.
- Free/cheap: TrulyInbox free = 1 mailbox, 10 warmup emails/day; E-Warmup free = 1 mailbox; paid unlimited about $29-41/mo; most others are 7-day trials **[vendor lists, unverified]**. https://vedain.com/blog/12-best-free-email-warmup-tools-for-cold-outreach-2026
- **Recommendation: skip building; build a ramp into the scheduler** (day 1-3: 5/day, add 3-5/day each week up to a per-mailbox cap, real prospects, answer real replies fast). Optionally use a free one-mailbox warmup tier on a brand-new mailbox. Buy only if volume exceeds ~100/day across several domains.

## 11. Lead finding

Do not integrate. The Claude skills already write enriched, scored rows to the Sheet; the campaign tool should import from the Sheet and honour its columns (O fit, S status, T hook). Duplicating discovery, enrichment and spend-approval adds scope and risks clobbering skill-managed data.

## 12. LinkedIn

- No official API lets an individual send connection requests or DMs, or read their inbox programmatically. Official APIs cover sign-in, sharing, ads/marketing and partner-only products; messaging needs approved Partner Program access, which vendors say is very rarely granted **[vendor blogs]**. https://learn.microsoft.com/en-ca/linkedin/shared/linkedin-api-partner-support-guide , https://learn.microsoft.com/en-my/linkedin/shared/integrations/communications/messages
- Unofficial automation breaches LinkedIn's terms and risks account restriction; it also conflicts with the owner's rule of manual browsing only.
- Scope: keep manual checkboxes U (LI request sent), V (request_accepted), W (replied_back). The app can show a "LinkedIn to-do" queue with suggested note text and write ticks back to the Sheet.

## Open items to verify before building
1. Hostinger `message.received` webhook payload (send a test) and whether the owner's plan includes Mail API access.
2. Whether the Hostinger mailbox works over SMTP/IMAP with the same credentials (needed for threading headers and unsubscribe header).
3. Whether the Workspace admin allows app passwords/IMAP on the Gmail mailbox.
4. Current Gemini/NVIDIA/Cerebras/Groq free limits in their dashboards.
5. Outbound 465/587 on the chosen VPS provider.
