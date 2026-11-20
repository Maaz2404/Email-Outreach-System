import { test } from "node:test";
import assert from "node:assert/strict";
import { leadKey, normalizeDomain, isValidEmail } from "../lib/leadIdentity.ts";
import { rowsToLeads, colLetter, mapHeader, STANDARD_HEADER } from "../lib/sheetSchema.ts";
import { assignEqually, randomTimes, dailyVolumeWarnings, nextRetryAt } from "../lib/schedule.ts";
import { isBounce, bouncedRecipients, isAutoReply, type InboundView } from "../lib/inboundDetect.ts";
import { extractJson, buildDraftMessages } from "../lib/prompts.ts";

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
  assert.deepEqual(dailyVolumeWarnings(new Map([[1, 100], [2, 101]]), start, end, 50), [{ mailboxId: 2, perDay: 51 }]);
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

test("extractJson survives code fences, prose and braces inside strings", () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"subject": "hi {x}", "body": "a\\"b"}\n```'), { subject: "hi {x}", body: 'a"b' });
  assert.equal(extractJson("no json here"), null);
});

test("draft prompt omits Not found fields and carries model emails", () => {
  const msgs = buildDraftMessages(
    { method: "four_step", personalisation: "", who_am_i: "I build bots", offer: "free until it works", cta: "reply yes", example_email: "", model_emails: ["Hi X, ..."] },
    { Organization: "Acme", Contact: "Jo", "Company info": "Not found", "Personalisation notes": "launched in Dubai (site, 2026-10)" },
    "Maaz",
  );
  const user = msgs[1].content;
  assert.ok(user.includes("launched in Dubai"));
  assert.ok(!user.includes("Company info"));
  assert.ok(user.includes("model 1"));
});
