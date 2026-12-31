// Prompt building for drafting and reply classification. Pure: no I/O.
import { DRAFT_INPUT_COLUMNS } from "./sheetSchema.ts";

export type Method = "four_step" | "example" | "locked_offer";

export interface DraftingBrief {
  method: Method;
  personalisation: string;
  who_am_i: string;
  offer: string;
  cta: string;
  example_email: string;
  subject_guide: string;
  example_subject: string;
  locked_subject?: string;
  locked_template?: string;
  model_emails: string[];
  signature?: string;
  rules?: string;
  constraints?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const STYLE_RULES = `You write cold outreach emails that read like one person writing to another, not B2B marketing.
Rules:
- Short and direct: 45-85 words, 2-4 short sentences, plain text, no emojis, no bullet points. Do not use markdown or links unless the brief explicitly includes [text](url) links (if it does, preserve those exact [text](url) links verbatim).
- No corporate phrases ("I hope this finds you well", "leverage", "synergy", "solutions", "reach out"). Avoid technical jargon like "AI" or "LLM" unless the brief explicitly asks for it — describe the concrete business outcome in plain English.
- Open with business/operational relevance first: use a public fact about their business from the lead data (e.g. active ads, reviews, hiring, booking/WhatsApp flow) that connects naturally to the offer, rather than forcing personal trivia into line 1.
- Write clean, natural, direct prose with no deliberate typos.
- Never invent facts about the lead. Only use facts from the lead data. If a fact is missing, write around it.
- Never invent results, clients, numbers or case studies for the sender. Social proof may only restate what the brief says about the sender.
- Subject: unless the instructions give a subject, 2-5 words, lowercase-ish, personal or operational, never salesy.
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
  const rulesText = (brief.rules ?? "").trim();
  const rulesBlock = rulesText
    ? `\n\nRequired rules / MUST do (strictly obey every rule below — these override general style suggestions):\n${rulesText}`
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
      content: `Sender first name: ${senderFirstName}\n\n${instructions}${linkRule}${sigRule}${rulesBlock}${consRule}${modelEmailsBlock(brief.model_emails)}${extra}\n\nLead data:\n${leadBlock(fields)}`,
    },
  ];
}

// ---- Locked offer template: deterministic {{ ... }} slot extraction & assembly ----

export interface TemplateSlot {
  id: string;
  instruction: string;
  start: number;
  end: number;
}

const SLOT_RE = /\{\{([\s\S]*?)\}\}/g;

/** Extract every {{ ... }} placeholder in order, assigning deterministic IDs (e.g. body_1, body_2). */
export function extractTemplateSlots(template: string, prefix = "slot"): TemplateSlot[] {
  const slots: TemplateSlot[] = [];
  const re = new RegExp(SLOT_RE.source, "g");
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = re.exec(template)) !== null) {
    idx++;
    slots.push({
      id: `${prefix}_${idx}`,
      instruction: m[1].trim(),
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return slots;
}

function renderTemplateWithIds(template: string, slots: TemplateSlot[]): string {
  if (slots.length === 0) return template;
  let out = "";
  let pos = 0;
  for (const s of slots) {
    out += template.slice(pos, s.start) + `[[${s.id}]]`;
    pos = s.end;
  }
  return out + template.slice(pos);
}

/** Deterministically splice validated slot values into the exact locked template. */
export function spliceTemplateSlots(template: string, slots: TemplateSlot[], values: Record<string, string>): string {
  if (slots.length === 0) return template;
  const missing: string[] = [];
  for (const s of slots) {
    const v = values[s.id];
    if (typeof v !== "string" || !v.trim()) missing.push(`${s.id} (${s.instruction})`);
  }
  if (missing.length > 0) {
    throw new Error(`LLM missed required template slot(s): ${missing.join(", ")}`);
  }
  let out = "";
  let pos = 0;
  for (const s of slots) {
    const v = values[s.id].trim();
    if (/\{\{|\}\}/.test(v)) {
      throw new Error(`LLM returned unresolved placeholder braces in ${s.id}`);
    }
    out += template.slice(pos, s.start) + v;
    pos = s.end;
  }
  return out + template.slice(pos);
}

const LOCKED_SLOT_RULES = `You fill ONLY the numbered [[slot]] placeholders inside a locked cold email template.
Everything outside the placeholders is locked in code and assembled deterministically — you NEVER rewrite or repeat the locked text.
Strict rules:
- Base EVERY slot value strictly on the provided Lead data. NEVER invent facts, names, reviews, ads, numbers, or claims not present in Lead data.
- If a slot asks for a detail that is missing from Lead data, write a short, natural, truthful fallback using ONLY facts that ARE present in Lead data (never output "Not found", "N/A", or bracket placeholders).
- Make each slot value fit the surrounding sentence grammar, capitalization, and punctuation seamlessly — do NOT duplicate words or punctuation that already appear right before or after [[slot]] in the template.
- Plain text only, clean natural prose, no corporate filler, no emojis, no markdown, no links.
- Do not include {{ or }} braces in any value.
Return ONLY a JSON object with the exact requested keys.`;

export interface LockedOfferPlan {
  subjectTemplate: string;
  bodyTemplate: string;
  subjectSlots: TemplateSlot[];
  bodySlots: TemplateSlot[];
  needsSubjectGeneration: boolean;
  needsLlm: boolean;
}

export function planLockedOffer(brief: DraftingBrief): LockedOfferPlan {
  const bodyTemplate = (brief.locked_template ?? "").trim();
  if (!bodyTemplate) throw new Error("Locked template is empty");
  const subjectTemplate = (brief.locked_subject ?? "").trim();
  const subjectSlots = extractTemplateSlots(subjectTemplate, "subj");
  const bodySlots = extractTemplateSlots(bodyTemplate, "body");
  const needsSubjectGeneration = subjectTemplate.length === 0;
  const needsLlm = needsSubjectGeneration || subjectSlots.length > 0 || bodySlots.length > 0;
  return { subjectTemplate, bodyTemplate, subjectSlots, bodySlots, needsSubjectGeneration, needsLlm };
}

/** Build the LLM prompt that fills ONLY the {{ ... }} slots of a locked_offer brief. */
export function buildLockedOfferMessages(
  brief: DraftingBrief,
  fields: Record<string, string>,
  senderFirstName: string,
  instruction?: string,
): { plan: LockedOfferPlan; messages: ChatMessage[] } {
  const plan = planLockedOffer(brief);
  const allSlots = [...plan.subjectSlots, ...plan.bodySlots];
  const slotList = allSlots.map((s) => `- ${s.id}: ${s.instruction}`).join("\n");

  const expectedShape = plan.needsSubjectGeneration
    ? allSlots.length > 0
      ? `{"subject": "<2-5 word lowercase personal/operational subject>", "slots": {${allSlots.map((s) => `"${s.id}": "..."`).join(", ")}}}`
      : `{"subject": "<2-5 word lowercase personal/operational subject>"}`
    : `{"slots": {${allSlots.map((s) => `"${s.id}": "..."`).join(", ")}}}`;

  const rulesText = (brief.rules ?? "").trim();
  const rulesBlock = rulesText
    ? `\n\nRequired rules / MUST do (strictly obey every rule below):\n${rulesText}`
    : "";
  const cons = (brief.constraints ?? "").trim();
  const consRule = cons
    ? `\n\nHard constraints / Do NOT do (strictly obey every rule below):\n${cons}`
    : "";
  const extra = instruction?.trim() ? `\n\nExtra instruction for this draft (follow carefully): ${instruction.trim()}` : "";

  const subjectPreview = plan.needsSubjectGeneration
    ? "(generate a 2-5 word lowercase subject)"
    : renderTemplateWithIds(plan.subjectTemplate, plan.subjectSlots);
  const bodyPreview = renderTemplateWithIds(plan.bodyTemplate, plan.bodySlots);

  const user = [
    `Sender first name: ${senderFirstName}`,
    `\nLocked email preview (DO NOT return this text — only fill the [[id]] slots):\nSubject: ${subjectPreview}\n\n${bodyPreview}`,
    allSlots.length > 0 ? `\nSlots to fill:\n${slotList}` : "",
    rulesBlock,
    consRule,
    extra,
    `\n\nLead data:\n${leadBlock(fields)}`,
    `\n\nReturn ONLY valid JSON matching this exact shape:\n${expectedShape}`,
  ]
    .filter(Boolean)
    .join("");

  return {
    plan,
    messages: [
      { role: "system", content: LOCKED_SLOT_RULES },
      { role: "user", content: user },
    ],
  };
}

/** Assemble final subject + body from the LLM's slot JSON, keeping 100% of locked text untouched. */
export function assembleLockedOffer(
  plan: LockedOfferPlan,
  rawLlmContent: string,
): { subject: string; body: string } {
  if (!plan.needsLlm) {
    return { subject: plan.subjectTemplate, body: plan.bodyTemplate };
  }
  const parsed = extractJson<{ subject?: unknown; slots?: Record<string, unknown> }>(rawLlmContent);
  if (!parsed) throw new Error("LLM did not return valid JSON for locked template slots");

  const slotsMap: Record<string, string> = {};
  if (parsed.slots && typeof parsed.slots === "object") {
    for (const [k, v] of Object.entries(parsed.slots)) {
      if (typeof v === "string") slotsMap[k] = v;
    }
  }

  let subject: string;
  if (plan.needsSubjectGeneration) {
    const gen = typeof parsed.subject === "string" ? parsed.subject.trim() : "";
    if (!gen) throw new Error("LLM did not return a subject");
    subject = gen;
  } else {
    subject = spliceTemplateSlots(plan.subjectTemplate, plan.subjectSlots, slotsMap).trim();
  }

  const body = spliceTemplateSlots(plan.bodyTemplate, plan.bodySlots, slotsMap).trim();
  return { subject, body };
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
