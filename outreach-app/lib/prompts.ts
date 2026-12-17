// Prompt building for drafting and reply classification. Pure: no I/O.
import { DRAFT_INPUT_COLUMNS } from "./sheetSchema.ts";

export type Method = "four_step" | "example";

export interface DraftingBrief {
  method: Method;
  personalisation: string;
  who_am_i: string;
  offer: string;
  cta: string;
  example_email: string;
  subject_guide: string;
  example_subject: string;
  model_emails: string[];
  signature?: string;
  constraints?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const STYLE_RULES = `You write cold outreach emails that read like one person writing to another, not B2B marketing.
Rules:
- Short and casual: 70-130 words, short paragraphs, plain text, no emojis, no bullet points. Do not use markdown or links unless the brief explicitly includes [text](url) links (if it does, preserve those exact [text](url) links verbatim).
- No corporate phrases ("I hope this finds you well", "leverage", "synergy", "solutions", "reach out").
- It must not feel like a pitch in the first lines. Open with a specific observation about them.
- Leave in one small natural imperfection (e.g. a lowercase "i" or a missing apostrophe), like a real person typing fast.
- Never invent facts about the lead. Only use facts from the lead data. If a fact is missing, write around it.
- Never invent results, clients, numbers or case studies for the sender. Social proof may only restate what the brief says about the sender.
- Subject: unless the instructions give a subject, 2-6 words, lowercase-ish, personal (often their first name), never salesy.
- Sign off with just the sender's first name, unless a campaign signature is provided (in which case omit any sign-off so the exact signature can be appended automatically).
Return ONLY a JSON object: {"subject": "...", "body": "..."}.`;

function leadBlock(fields: Record<string, string>): string {
  return DRAFT_INPUT_COLUMNS.map((c) => [c, (fields[c] ?? "").trim()] as const)
    .filter(([, v]) => v && !/^(not found|not checked)$/i.test(v))
    .map(([c, v]) => `${c}: ${v}`)
    .join("\n");
}

function modelEmailsBlock(models: string[]): string {
  const m = models.map((s) => s.trim()).filter(Boolean);
  if (m.length === 0) return "";
  return (
    "\n\nModel emails (these got good results before; match their tone, length and rhythm, but do not copy sentences):\n" +
    m.map((e, i) => `--- model ${i + 1} ---\n${e}`).join("\n")
  );
}

function subjectLine(guide: string): string {
  return `Subject: ${guide.trim()}
If that is a finished subject line, use it exactly, only filling in lead details it asks for (e.g. their first name or company). If it is guidance, write a subject that follows it.`;
}

export function buildDraftMessages(
  brief: DraftingBrief,
  fields: Record<string, string>,
  senderFirstName: string,
  instruction?: string,
): ChatMessage[] {
  let instructions: string;
  if (brief.method === "four_step") {
    instructions = `Write the email in 4 parts, in this order. For parts 2-4, keep the meaning and tone of my notes but put it in your own words; never copy them word for word.
1. Personalisation (greeting + specific observation or common ground + a natural segue). You have the most freedom here: build it from the lead data. My guidance: ${brief.personalisation || "(none, use the lead data)"}
2. Who am I (who I am + one specific result): ${brief.who_am_i}
3. Offer (an observation about their business + a low-risk offer): ${brief.offer}
4. CTA (one specific, easy ask): ${brief.cta}`;
    if (brief.subject_guide.trim()) instructions += `\n\n${subjectLine(brief.subject_guide)}`;
  } else {
    instructions = `Here is an example email. Write a new email for this lead with the same structure, tone, length and offer, personalised with the lead data. Do not copy its personalised lines.
--- example ---
${brief.example_subject.trim() ? `Subject: ${brief.example_subject.trim()}\n\n` : ""}${brief.example_email}
--- end example ---`;
    if (brief.example_subject.trim())
      instructions += `
Write a subject in the same style as the example's subject (same length and tone; keep it word for word if it has nothing lead-specific in it).`;
  }
  const hasBriefLinks = /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/.test(instructions);
  const linkRule = hasBriefLinks
    ? "\n\nEmbedded links: The brief contains Markdown links in the form [anchor text](https://...). Keep those exact [anchor text](https://...) links verbatim in the email body (do not remove, shorten, or rewrite the URLs)."
    : "";
  const sig = (brief.signature ?? "").trim();
  const sigRule = sig
    ? `\n\nSignature: Do NOT include a closing sign-off or your name at the end of the body — this exact signature will be automatically appended to every email:\n---\n${sig}\n---`
    : "";
  const cons = (brief.constraints ?? "").trim();
  const consRule = cons
    ? `\n\nHard constraints / Do NOT do (strictly obey every rule below — these override general style suggestions):\n${cons}`
    : "";
  const extra = instruction?.trim() ? `\n\nExtra instruction for this draft (follow carefully): ${instruction.trim()}` : "";
  return [
    { role: "system", content: STYLE_RULES },
    {
      role: "user",
      content: `Sender first name: ${senderFirstName}\n\n${instructions}${linkRule}${sigRule}${consRule}${modelEmailsBlock(brief.model_emails)}${extra}\n\nLead data:\n${leadBlock(fields)}`,
    },
  ];
}

/** Starting Follow-up prompt; editable on the Follow-ups tab. */
export const DEFAULT_FOLLOWUP_PROMPT = `2-4 short lines, casual, like a quick nudge from a real person.
Reference my first email in one short phrase (don't summarise it).
Add one new angle or reason it's worth a reply, taken from what the first email already says.
Repeat the same ask as the first email, just as easy to say yes to.
Never write "just following up", "circling back", "bumping this" or "hope you're well".
Sign off with just my first name.`;

// Fixed rules beneath the editable Follow-up prompt (not editable: they stop invented claims).
const FOLLOWUP_RULES = `You write a short follow-up to a cold email the sender already sent. It goes in the same email thread and the lead has not replied.
Fixed rules (they override any instruction below):
- Plain text, no markdown, no links, no emojis, no subject line.
- Never invent results, clients, numbers or case studies.
- Never add facts about the lead, their company or the sender that are not in the original email.
Return ONLY a JSON object: {"body": "..."}.`;

/** The LLM sees only the Follow-up prompt and the original email (ADR 0003), never sheet fields. */
export function buildFollowupMessages(
  followupPrompt: string,
  original: { subject: string; body: string },
  senderFirstName: string,
): ChatMessage[] {
  return [
    { role: "system", content: FOLLOWUP_RULES },
    {
      role: "user",
      content: `Instructions for the follow-up:
${followupPrompt.trim() || DEFAULT_FOLLOWUP_PROMPT}

Sender first name: ${senderFirstName}

--- original email (subject: ${original.subject}) ---
${original.body}
--- end ---`,
    },
  ];
}

export const REPLY_CATEGORIES = ["interested", "not_now", "not_interested", "wrong_person", "out_of_office", "bounce"] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];

export function buildClassifyMessages(original: string, reply: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: `Classify a reply to a cold email into exactly one category:
- interested: wants to talk, asks a question about the offer, says yes, asks for the video/details
- not_now: polite maybe-later, busy, revisit in future
- not_interested: no, unsubscribe, stop emailing, already have a solution
- wrong_person: not the right contact, left the company, redirects to someone else
- out_of_office: automatic away/vacation message
- bounce: delivery failure notice
Return ONLY JSON: {"category": "<one of the above>"}`,
    },
    { role: "user", content: `Original email:\n${original.slice(0, 1500)}\n\nReply:\n${reply.slice(0, 3000)}` },
  ];
}

/** Pull the first JSON object out of an LLM response. */
export function extractJson<T = Record<string, unknown>>(text: string): T | null {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      const raw = cleaned.slice(start, i + 1);
      try {
        return JSON.parse(raw) as T;
      } catch {
        // Some models leave a trailing comma before } or ]; that is the only repair attempted.
        try {
          return JSON.parse(raw.replace(/,(\s*[}\]])/g, "$1")) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
