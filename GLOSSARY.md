# Outreach

Single-user cold outreach: leads researched into the Lead Engine sheet are turned into emails, sent from connected mailboxes on a schedule, and tracked back into the sheet.

## Language

### Leads

**Lead**:
One person at one organisation, held as one row on an ICP's lead tab in the Lead Engine sheet and identified by Website + Contact. The sheet is the source of truth for every lead field.
_Avoid_: Contact, prospect, record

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
A list of confirmed emails waiting to be sent at random intervals within a chosen period, from one or more chosen Mailboxes, plus the Drafting brief its Drafts were written from. A Mailbox belongs to at most one active Campaign.
_Avoid_: Queue, batch, sequence

**Follow-up**:
A later email to a Lead, written by hand for one sent email and sent from the same Mailbox in the same thread.
_Avoid_: Bump, step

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
