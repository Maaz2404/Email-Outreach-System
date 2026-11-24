# 0003: Follow-ups are a separate module, and the Daily limit lives on the Mailbox

Date: 2026-11-23. Status: accepted.

Follow-ups are prepared by a **Follow-up module** that sits beside Campaigns, not as steps inside a Campaign. Each day it ranks unanswered first emails (at least 3 days old, from any Campaign) by the Lead's Fit, drafts one Follow-up for the top ones from a single editable Follow-up prompt, and holds them for confirmation; each sends as a reply in the original thread from the original Mailbox. Campaigns keep their existing shape (first emails spread over a chosen period). We chose this over making Campaigns multi-step sequences because a Mailbox moves between Campaigns while Follow-ups for an older Campaign are still due, and because the owner wants one daily view to rank, reorder and drop Follow-ups across all Campaigns.

Because sends from several Campaigns and the Follow-up module share a Mailbox, the **Daily limit** (default 30) and the **Follow-up share** (default 15) are Mailbox settings, counted per Pakistan-time day. Anything that would exceed them, including a manual Follow-up, waits for the next day rather than sending.

**Amended 2026-11-24:** the Daily limit now only warns; blocking moved to an optional per-Mailbox **Hard cap** (blank = none). With a cap, the rules above apply with the cap in place of the Daily limit. Mailboxes can also serve several Campaigns at once.

## Considered options
- **Campaign sequences (first email + step N after X days):** rejected; ties Follow-ups to a Campaign's Mailboxes and period, and the per-day split would have to be coordinated across Campaigns anyway.
- **Per-Campaign daily cap:** rejected; a Mailbox's reputation is what the limit protects, and it doesn't care which Campaign an email belongs to.

## Consequences
- A Campaign can finish after its period end when a Hard cap pushes first emails to the next day; the Campaign page shows this.
- The LLM sees only the Follow-up prompt and the original email, not sheet fields, so a Follow-up can't introduce lead facts the first email didn't already use.
- The old hidden per-Campaign follow-up settings (`followup_brief`, `followup_wait_days`, `followup_max`, `auto_followups`) are removed.
