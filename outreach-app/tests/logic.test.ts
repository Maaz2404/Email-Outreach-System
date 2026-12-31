import { test } from "node:test";
import assert from "node:assert/strict";
import { leadKey, normalizeDomain, isValidEmail } from "../lib/leadIdentity.ts";
import { rowsToLeads, colLetter, mapHeader, mapWriteToSheet, trackingColumnsFor, STANDARD_HEADER } from "../lib/sheetSchema.ts";
import {
  assignEqually, randomTimes, dailyVolumeWarnings, nextRetryAt, pktDayStart, pktDateKey, pktMinutes, parseHm, nextWindow, mayAddSend,
} from "../lib/schedule.ts";
import { orderLineup, fitRank } from "../lib/followups.ts";
import { isBounce, bouncedRecipients, isAutoReply, threadMessageIds, type InboundView } from "../lib/inboundDetect.ts";
import {
  extractJson, buildDraftMessages,
  extractTemplateSlots, buildLockedOfferMessages, assembleLockedOffer, planLockedOffer,
} from "../lib/prompts.ts";

test("lead identity ignores protocol, www, path and case", () => {
  assert.equal(normalizeDomain("https://www.Resal.me/en/about"), "resal.me");
  assert.equal(leadKey("http://resal.me", " Hatem  Ali "), leadKey("resal.me/", "hatem ali"));
});

test("email validation rejects Not found and blanks", () => {
  assert.ok(isValidEmail("hatem@resal.me"));
  for (const bad of ["Not found", "", "info@", "a b@c.com"]) assert.ok(!isValidEmail(bad), bad);
});

test("rowsToLeads maps by header name, keeps sheet row numbers and skips blank rows", () => {
  const header = ["Organization", "Website", "Contact", "email_sent"];
  const { leads } = rowsToLeads([header, ["Acme", "acme.com", "Jo Doe", "TRUE"], [], ["Beta", "https://beta.io", "Al B"]]);
  assert.equal(leads.length, 2);
  assert.equal(leads[0].row, 2);
  assert.equal(leads[1].row, 4);
  assert.equal(leads[0].fields.email_sent, "TRUE");
  assert.equal(leads[1].fields.email_sent, "");
  assert.equal(leads[1].key, "beta.io|al b");
});

test("standard header places tracking columns at S..X and Sources at Y", () => {
  const m = mapHeader([...STANDARD_HEADER]);
  assert.equal(colLetter(m.get("LI request sent")!), "S");
  assert.equal(colLetter(m.get("email_reply")!), "X");
  assert.equal(colLetter(m.get("Sources")!), "Y");
  assert.equal(colLetter(26), "AA");
});

test("AI Startups custom header normalizes to canonical lead fields and maps writes back", () => {
  const header = [
    "Date Added", "Company Name", "Domain", "Source", "Source URL", "Stage / Signal",
    "Founder Name", "Founder Role", "Founder LinkedIn", "Work Email", "Email Verified",
    "Location (Geo)", "Remote Policy", "Outreach Hook", "Status", "Relevance Badge",
  ];
  const { leads } = rowsToLeads([
    header,
    [
      "2026-12-16", "Starloom AI", "starloomai.com", "HN", "https://news.ycombinator.com/item?id=1",
      "Pre-seed", "Zainab Arif", "Founder", "https://linkedin.com/in/zainab", "hello@starloomai.com",
      "TRUE", "San Francisco, USA", "Remote (Worldwide)", "Loved your HN launch", "Ready",
      "🔥 Top Match — Founding AI Engineer",
    ],
    [
      "2026-12-16", "Taskdesk", "taskdesk.dev", "HN", "https://news.ycombinator.com/item?id=2",
      "Early-stage", "Janik S", "Founder", "", "hi@taskdesk.dev",
      "pattern+MX", "Munich, Germany", "Remote", "Nice agent runner", "Replied",
      "✅ Strong Fit — Applied AI Engineer",
    ],
  ]);
  assert.equal(leads[0].key, "starloomai.com|zainab arif");
  assert.equal(leads[0].fields.Organization, "Starloom AI");
  assert.equal(leads[0].fields["Email (person)"], "hello@starloomai.com");
  assert.equal(leads[0].fields["Email status"], "Verified");
  assert.equal(leads[0].fields.Fit, "Hot");
  assert.equal(leads[0].fields["Fit reason"], "🔥 Top Match — Founding AI Engineer");
  assert.equal(leads[0].fields.Location, "San Francisco, USA");
  assert.equal(leads[0].fields["Personal hook / common ground"], "Loved your HN launch");
  assert.equal(leads[0].fields["Problems / signals"], "Pre-seed");
  assert.equal(leads[0].fields.email_sent, "FALSE");

  assert.equal(leads[1].fields["Email status"], "pattern+MX");
  assert.equal(leads[1].fields.Fit, "Warm");
  assert.equal(leads[1].fields.email_sent, "TRUE");
  assert.equal(leads[1].fields.email_reply, "TRUE");

  const hm = mapHeader(header);
  assert.deepEqual(trackingColumnsFor(hm), ["email_sent", "followup_sent", "email_reply"]);
  assert.deepEqual(mapWriteToSheet(hm, { "Email (person)": "new@starloomai.com" }), { "Work Email": "new@starloomai.com" });
  assert.deepEqual(mapWriteToSheet(hm, { "LinkedIn (person)": "https://linkedin.com/in/x" }), { "Founder LinkedIn": "https://linkedin.com/in/x" });
  assert.deepEqual(mapWriteToSheet(hm, { email_sent: true }), { Status: "Emailed" });
  assert.deepEqual(mapWriteToSheet(hm, { followup_sent: true }), { Status: "Followed up" });
  assert.deepEqual(mapWriteToSheet(hm, { email_reply: true }), { Status: "Replied" });
});

test("assignEqually splits evenly and fills the emptiest mailbox first", () => {
  const out = assignEqually([1, 2, 3, 4, 5], [10, 20], new Map([[10, 2]]));
  const counts = [...out.values()].reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>());
  // 10 already holds 2: the new emails go to 20 until both are level, then alternate
  const total10 = (counts.get(10) ?? 0) + 2;
  const total20 = counts.get(20) ?? 0;
  assert.equal((counts.get(10) ?? 0) + total20, 5);
  assert.ok(Math.abs(total10 - total20) <= 1);
  assert.equal([...out.entries()][0][1], 20);
});

test("assignEqually honours weighted splits (60:40 and 3-way) in batches or one-by-one", () => {
  const weights = new Map([[10, 60], [20, 40]]);
  const batch = assignEqually([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [10, 20], new Map(), weights);
  const batchCounts = [...batch.values()].reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>());
  assert.equal(batchCounts.get(10), 6);
  assert.equal(batchCounts.get(20), 4);

  // one-by-one produces the exact same 6:4 split
  const running = new Map<number, number>();
  for (let id = 1; id <= 10; id++) {
    const mb = assignEqually([id], [10, 20], running, weights).get(id)!;
    running.set(mb, (running.get(mb) ?? 0) + 1);
  }
  assert.equal(running.get(10), 6);
  assert.equal(running.get(20), 4);

  // 3-way 70:20:10 split across 10 emails -> 7, 2, 1
  const three = assignEqually([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2, 3], new Map(), new Map([[1, 70], [2, 20], [3, 10]]));
  const threeCounts = [...three.values()].reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>());
  assert.equal(threeCounts.get(1), 7);
  assert.equal(threeCounts.get(2), 2);
  assert.equal(threeCounts.get(3), 1);
});

test("randomTimes stays inside the period, is ordered and never collides", () => {
  const start = new Date("2026-11-20T09:00:00Z");
  const end = new Date("2026-11-20T12:00:00Z");
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const t = randomTimes(10, start, end, rand);
  assert.equal(t.length, 10);
  for (let i = 0; i < t.length; i++) {
    assert.ok(t[i] >= start && t[i] < end);
    if (i) assert.ok(t[i] > t[i - 1]);
  }
  assert.throws(() => randomTimes(3, end, start));
});

test("daily volume warning only above the threshold", () => {
  const start = new Date("2026-11-20T00:00:00Z");
  const end = new Date("2026-11-22T00:00:00Z");
  assert.deepEqual(dailyVolumeWarnings(new Map([[1, 100], [2, 101]]), start, end, () => 50), [{ mailboxId: 2, perDay: 51, limit: 50 }]);
  assert.deepEqual(dailyVolumeWarnings(new Map([[1, 70], [2, 70]]), start, end, (m) => (m === 1 ? 30 : 40)), [{ mailboxId: 1, perDay: 35, limit: 30 }]);
});

test("Pakistan days start at 19:00 UTC and have no DST", () => {
  assert.equal(pktDayStart(new Date("2026-11-23T18:59:00Z")).toISOString(), "2026-11-22T19:00:00.000Z");
  assert.equal(pktDayStart(new Date("2026-11-23T19:00:00Z")).toISOString(), "2026-11-23T19:00:00.000Z");
  assert.equal(pktDateKey(new Date("2026-11-23T19:30:00Z")), "2026-11-24");
  assert.equal(pktMinutes(new Date("2026-11-23T05:00:00Z")), 600, "05:00 UTC is 10:00 PKT");
  assert.equal(parseHm("13:00"), 780);
  assert.throws(() => parseHm("25:00"));
});

test("sending window: rest of today's, or tomorrow's once it has ended", () => {
  const [s, e] = [13 * 60, 22 * 60]; // 08:00-17:00 UTC
  const before = nextWindow(new Date("2026-11-23T03:00:00Z"), s, e);
  assert.deepEqual([before.start.toISOString(), before.end.toISOString()], ["2026-11-23T08:00:00.000Z", "2026-11-23T17:00:00.000Z"]);
  const during = nextWindow(new Date("2026-11-23T10:00:00Z"), s, e);
  assert.equal(during.start.toISOString(), "2026-11-23T10:00:00.000Z");
  const after = nextWindow(new Date("2026-11-23T17:30:00Z"), s, e);
  assert.equal(after.start.toISOString(), "2026-11-24T08:00:00.000Z");
  assert.throws(() => nextWindow(new Date(), e, s));
});

test("Daily limit: Follow-ups capped at their share, first emails get the rest minus held slots", () => {
  const u = (total: number, followups: number, followupsDueToday = 0) => ({ total, followups, followupsDueToday });
  assert.equal(mayAddSend("followup", u(10, 14), 30, 15), true);
  assert.equal(mayAddSend("followup", u(10, 15), 30, 15), false, "share used up");
  assert.equal(mayAddSend("followup", u(30, 5), 30, 15), false, "daily limit reached");
  assert.equal(mayAddSend("first", u(29, 4), 30, 15), true, "4 Follow-ups sent → first emails may use the other 26");
  assert.equal(mayAddSend("first", u(25, 4, 2), 30, 15), true);
  assert.equal(mayAddSend("first", u(28, 4, 2), 30, 15), false, "2 Follow-ups still due today hold 2 slots");
  assert.equal(mayAddSend("first", u(14, 0, 15), 30, 15), true);
  assert.equal(mayAddSend("first", u(15, 0, 15), 30, 15), false, "15 confirmed Follow-ups still due hold their slots");
  assert.equal(mayAddSend("first", u(15, 0, 40), 30, 15), false, "held slots never exceed the share");
  assert.equal(mayAddSend("first", u(16, 0, 40), 30, 15), false);
  assert.equal(mayAddSend("first", u(14, 0, 40), 30, 15), true);
});

test("Line-up: Fit then oldest; manual order keeps its slots; newcomers take their Fit slot", () => {
  const e = (emailId: number, fit: string, sentAt: string, rank: number | null = null) => ({ emailId, fit, sentAt, rank });
  assert.deepEqual([fitRank("Hot"), fitRank(" warm "), fitRank("Cold"), fitRank("")], [0, 1, 2, 3]);
  const byFit = orderLineup([e(1, "Cold", "2026-11-01"), e(2, "Hot", "2026-11-03"), e(3, "Hot", "2026-11-02"), e(4, "", "2026-11-01"), e(5, "Warm", "2026-11-05")]);
  assert.deepEqual(byFit.map((x) => x.emailId), [3, 2, 5, 1, 4]);
  // 1 (Cold) was moved above 2 (Hot) by hand; 3 (Hot, older) arrived later without a rank
  const mixed = orderLineup([e(1, "Cold", "2026-11-01", 0), e(2, "Hot", "2026-11-03", 1), e(3, "Hot", "2026-11-02")]);
  assert.deepEqual(mixed.map((x) => x.emailId), [3, 1, 2]);
});

test("retry delays are 5 then 30 minutes, then give up", () => {
  const now = new Date("2026-11-20T00:00:00Z");
  assert.equal(nextRetryAt(1, now)!.toISOString(), "2026-11-20T00:05:00.000Z");
  assert.equal(nextRetryAt(2, now)!.toISOString(), "2026-11-20T00:30:00.000Z");
  assert.equal(nextRetryAt(3, now), null);
});

const v = (p: Partial<InboundView>): InboundView => ({ from: "x@y.com", subject: "", text: "", headers: new Map(), ...p });

test("bounce detection and recipient extraction", () => {
  assert.ok(isBounce(v({ from: "mailer-daemon@googlemail.com" })));
  assert.ok(isBounce(v({ headers: new Map([["content-type", "multipart/report; report-type=delivery-status"]]) })));
  assert.ok(!isBounce(v({ subject: "Re: quick question" })));
  const text = "Final-Recipient: rfc822; ron@mxwholesale.co.uk\nAction: failed";
  assert.deepEqual(bouncedRecipients(text, new Set()), ["ron@mxwholesale.co.uk"]);
  assert.deepEqual(bouncedRecipients("could not deliver to will@frupro.com or other@x.com", new Set(["will@frupro.com"])), ["will@frupro.com"]);
});

test("auto-reply detection", () => {
  assert.ok(isAutoReply(v({ headers: new Map([["auto-submitted", "auto-replied"]]) })));
  assert.ok(isAutoReply(v({ subject: "Out of Office: back Monday" })));
  assert.ok(!isAutoReply(v({ headers: new Map([["auto-submitted", "no"]]), subject: "Re: hi" })));
});

test("thread ids come from In-Reply-To then References, deduped", () => {
  assert.deepEqual(threadMessageIds(v({ inReplyTo: "<a@x>" })), ["<a@x>"]);
  assert.deepEqual(threadMessageIds(v({ inReplyTo: "<a@x>", references: ["<b@x>", "<a@x>"] })), ["<a@x>", "<b@x>"]);
  assert.deepEqual(threadMessageIds(v({})), []);
});

test("extractJson survives code fences, prose and braces inside strings", () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"subject": "hi {x}", "body": "a\\"b"}\n```'), { subject: "hi {x}", body: 'a"b' });
  assert.equal(extractJson("no json here"), null);
});

test("draft prompt omits Not found fields and carries model emails", () => {
  const msgs = buildDraftMessages(
    { method: "four_step", personalisation: "", who_am_i: "I build bots", offer: "free until it works", cta: "reply yes", example_email: "", subject_guide: "", example_subject: "", model_emails: ["Hi X, ..."] },
    { Organization: "Acme", Contact: "Jo", "Company info": "Not found", "Personalisation notes": "launched in Dubai (site, 2026-10)" },
    "Maaz",
  );
  const user = msgs[1].content;
  assert.ok(user.includes("launched in Dubai"));
  assert.ok(!user.includes("Company info"));
  assert.ok(user.includes("model 1"));
  assert.ok(!user.includes("Subject:"), "no subject block when none is set");
});

test("draft prompt carries the subject for both methods", () => {
  const base = { personalisation: "", who_am_i: "", offer: "", cta: "", example_email: "Hi Sam, ...", subject_guide: "", example_subject: "", model_emails: [] };
  const four = buildDraftMessages({ ...base, method: "four_step", subject_guide: "quick one {first name}" }, { Contact: "Jo" }, "Maaz")[1].content;
  assert.ok(four.includes("Subject: quick one {first name}"));
  const ex = buildDraftMessages({ ...base, method: "example", example_subject: "quick one Sam" }, { Contact: "Jo" }, "Maaz")[1].content;
  assert.ok(ex.includes("Subject: quick one Sam\n\nHi Sam"));
});

test("STYLE_RULES enforces 45-85 words, business relevance, and no fake typos", () => {
  const msgs = buildDraftMessages(
    {
      method: "four_step", personalisation: "", who_am_i: "dev", offer: "free demo", cta: "mind if I send?",
      example_email: "", subject_guide: "", example_subject: "", model_emails: [],
      rules: "Start with Salam for GCC leads", constraints: "Never use em-dashes",
    },
    { Organization: "Dental Plus", Contact: "Sara" },
    "Maaz",
  );
  assert.ok(msgs[0].content.includes("45-85 words"));
  assert.ok(msgs[0].content.includes("business/operational relevance first"));
  assert.ok(!msgs[0].content.includes('lowercase "i"'));
  assert.ok(msgs[1].content.includes("Required rules / MUST do"));
  assert.ok(msgs[1].content.includes("Start with Salam for GCC leads"));
  assert.ok(msgs[1].content.includes("Hard constraints / Do NOT do"));
  assert.ok(msgs[1].content.includes("Never use em-dashes"));
});

test("locked_offer deterministically preserves 100% of text outside {{...}} slots", () => {
  const brief = {
    method: "locked_offer" as const,
    personalisation: "", who_am_i: "", offer: "", cta: "", example_email: "", subject_guide: "", example_subject: "",
    locked_subject: "quick question about {{company name}}",
    locked_template: "Hi {{first name}},\n\n{{1-sentence operational opener from reviews}}\n\nWe text missed callers back in 60s and book them automatically.\n\nMind if I send a 45-sec demo?",
    model_emails: [],
    rules: "Keep opener under 18 words",
    constraints: "Never mention AI",
  };
  const slots = extractTemplateSlots(brief.locked_template, "body");
  assert.equal(slots.length, 2);
  assert.equal(slots[0].id, "body_1");
  assert.equal(slots[1].instruction, "1-sentence operational opener from reviews");

  const { plan, messages } = buildLockedOfferMessages(brief, { Organization: "Smile Clinic", Contact: "Sara Khan", "Problems / signals": "Google review mentioned missed calls" }, "Maaz");
  assert.equal(plan.needsLlm, true);
  assert.ok(messages[1].content.includes("Required rules / MUST do"));
  assert.ok(messages[1].content.includes("Keep opener under 18 words"));
  assert.ok(messages[1].content.includes("Hard constraints / Do NOT do"));

  const out = assembleLockedOffer(plan, JSON.stringify({
    slots: {
      subj_1: "Smile Clinic",
      body_1: "Sara",
      body_2: "Noticed a recent Google review mentioning unanswered calls at Smile Clinic.",
    },
  }));
  assert.equal(out.subject, "quick question about Smile Clinic");
  assert.equal(
    out.body,
    "Hi Sara,\n\nNoticed a recent Google review mentioning unanswered calls at Smile Clinic.\n\nWe text missed callers back in 60s and book them automatically.\n\nMind if I send a 45-sec demo?",
  );

  // Rejects missing slot or leftover braces
  assert.throws(() => assembleLockedOffer(plan, JSON.stringify({ slots: { subj_1: "Smile Clinic", body_1: "Sara" } })), /missed required template slot/i);
  assert.throws(() => assembleLockedOffer(plan, JSON.stringify({ slots: { subj_1: "Smile Clinic", body_1: "{{Sara}}", body_2: "ok" } })), /unresolved placeholder braces/i);

  // Pure static locked template needs no LLM call
  const staticPlan = planLockedOffer({ ...brief, locked_subject: "quick question", locked_template: "Hi there,\n\nExact locked copy." });
  assert.equal(staticPlan.needsLlm, false);
  assert.deepEqual(assembleLockedOffer(staticPlan, ""), { subject: "quick question", body: "Hi there,\n\nExact locked copy." });
});
