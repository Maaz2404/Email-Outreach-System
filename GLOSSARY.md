# Outreach

Single-user cold outreach: leads researched into the Lead Engine sheet are turned into emails, sent from connected mailboxes on a schedule, and tracked back into the sheet.

## Language

### Leads

**Lead**:
One person at one organisation, held as one row on an ICP's lead tab in the Lead Engine sheet and identified by Website + Contact. The sheet is the source of truth for every lead field.
_Avoid_: Contact, prospect, record

**Fit**:
A Lead's score from research: Hot, Warm or Cold. It decides which Leads get attention first.
_Avoid_: Hotness, priority, score

**Lead list**:
One ICP lead tab (e.g. `Agencies`, `Gulf Marketplaces`), or a new tab/sheet, all sharing one standard header.
_Avoid_: Lead database, list

**Tracking field**:
A per-Lead checkbox (LI request sent, request_accepted, replied_back, email_sent, followup_sent, email_reply) that reads and writes the same in the app and in the sheet. Tracking fields are the only record of what has happened to a Lead; row colours mean nothing.
_Avoid_: Flag, tick, highlight

### Sending

**Mailbox**:
One connected sending address (Hostinger Email, Gmail/Workspace, ...) that the app sends from and reads replies from.
_Avoid_: Account, inbox, sender

**Draft**:
A generated, editable email for one Lead that has not yet been confirmed.
_Avoid_: Template

**Campaign**:
A list of confirmed emails waiting to be sent at random intervals within a chosen period, from one or more chosen Mailboxes, plus the Drafting brief its Drafts were written from. A Mailbox can serve several Campaigns at once; its Daily limit is shared across them.
_Avoid_: Queue, batch, sequence

**Follow-up**:
The one later email to a Lead who has not replied to a first email, sent as a reply in the same thread from the same Mailbox. Either prepared by the Follow-up module and confirmed, or written by hand. A Lead gets at most one.
_Avoid_: Bump, step, sequence

**Daily limit**:
The number of emails per Pakistan-time day, per Mailbox, above which the app warns, counting first emails and Follow-ups from every Campaign. It only warns: emails above it still send unless a Hard cap holds them.
_Avoid_: Quota, throttle

**Hard cap**:
An optional per-Mailbox maximum per Pakistan-time day. Emails that would go past it wait for the next day. Blank means no cap.
_Avoid_: Limit (that is the Daily limit)

**Follow-up share**:
How many Follow-ups a Mailbox gets drafted each day. When a Hard cap is set, it is also the most Follow-ups sent per day, and first emails get the rest of the cap.
_Avoid_: Split, reserve

**Follow-up module**:
The part of the app, separate from Campaigns, that each day picks unanswered first emails, has the LLM write their Follow-ups from the Follow-up prompt, and holds them for confirmation.
_Avoid_: Follow-up campaign, sequence

**Line-up**:
A Mailbox's ranked list of first emails eligible for a Follow-up, ordered by Fit, then age, unless reordered by hand. The top entries, up to the Follow-up share, are the next to be drafted.
_Avoid_: Queue, schedule, backlog

**Removed from follow-up**:
A first email that was taken out of the Line-up by hand and will never get a Follow-up.
_Avoid_: Excluded, skipped, blacklisted

**Follow-up prompt**:
The one editable instruction the LLM follows when writing every Follow-up.
_Avoid_: Template, follow-up brief

**Drafting brief**:
A Campaign's instructions to the LLM, in one of two methods: **4-step** (Personalisation, Who am I, Offer, CTA, followed in meaning and tone but not copied word for word) or **Example email** (one full email to imitate). Either method may also carry optional **Model emails**: past emails that got good results.
_Avoid_: Template, prompt

**Suppression list**:
Addresses and domains that must never be emailed again from any Mailbox or Campaign (unsubscribed, not interested, hard bounce, manual).
_Avoid_: Blacklist, blocklist, DNC

### Replies

**Reply**:
An inbound message from an address we have emailed, matched on the sender address, not the thread. Out-of-office replies and bounces are not Replies.
_Avoid_: Response

**Reply category**:
The label an inbound message gets: interested, not now, not interested, out of office, bounce, wrong person.
_Avoid_: Sentiment, intent
