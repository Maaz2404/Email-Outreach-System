// Follow-up module end to end against a local SMTP server: Line-up eligibility, preparation,
// confirmation, threaded sending, the Daily limit, removal, expiry and the daily 10:00 run.
// No LLM and no sheet are configured: drafts fail cleanly and Fit stays blank.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-followups-"));
process.env.DATA_DIR = dir;
process.env.APP_SECRET = "followup-test-secret-0123456789";
delete process.env.SHEET_ID;
for (const k of Object.keys(process.env)) if (/_API_KEY$|^LLM_/.test(k)) delete process.env[k];

const { all, get, run } = await import("../lib/db.ts");
const { pktDayStart, pktDateKey } = await import("../lib/schedule.ts");
const { createMailbox, updateMailbox } = await import("../lib/mailboxes.ts");
const { createCampaign, setCampaignMailboxes, manualFollowup, setState, confirm } = await import("../lib/campaigns.ts");
const { sendDue } = await import("../lib/sender.ts");
const { addSuppression } = await import("../lib/suppression.ts");
const fu = await import("../lib/followups.ts");

const received: ParsedMail[] = [];
let server: SMTPServer;
let port = 0;

before(async () => {
  server = new SMTPServer({
    secure: false, disabledCommands: ["STARTTLS"], allowInsecureAuth: true,
    onAuth: (_a, _s, cb) => cb(null, { user: "ok" }),
    onData: (stream, _s, cb) => { simpleParser(stream).then((m) => { received.push(m); cb(); }, cb); },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.server.address() as { port: number }).port;
});
after(async () => { await new Promise<void>((r) => server.close(() => r())); });

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function sentFirst(campaignId: number, mailboxId: number, to: string, daysAgo: number): number {
  const key = `lead.test|${to}`;
  return run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_row, lead_org, lead_name, to_addr, subject, body, status, sent_at, message_id)
     VALUES (?, ?, 'first', 'Agencies', ?, 2, 'Org', ?, ?, 'quick one', 'Hi there, first email', 'sent', ?, ?)`,
    campaignId, mailboxId, key, to.split("@")[0], to, ago(daysAgo), `<first-${to}>`,
  ).lastInsertRowid;
}

async function draftsSettled() {
  for (let i = 0; i < 100 && get("SELECT 1 FROM emails WHERE status = 'generating'"); i++) await new Promise((r) => setTimeout(r, 20));
}

test("Follow-up module: Line-up → prepare → confirm → send in thread, with the Daily limit", async () => {
  const mb = createMailbox({ email: "maaz@synconnekt.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1, followup_share: 2, hard_cap: 30 });
  const cid = createCampaign("FU");
  setCampaignMailboxes(cid, [mb]);

  const a = sentFirst(cid, mb, "a@lead.test", 4);
  sentFirst(cid, mb, "b@lead.test", 2); // too young
  const c = sentFirst(cid, mb, "c@lead.test", 5); // replied
  const d = sentFirst(cid, mb, "d@lead.test", 6.5); // last chance
  sentFirst(cid, mb, "e@lead.test", 5); // suppressed
  sentFirst(cid, mb, "f@lead.test", 7.5); // past the Line-up
  const g = sentFirst(cid, mb, "g@lead.test", 3.5); // out-of-office only
  run(`INSERT INTO replies (mailbox_id, email_id, lead_tab, lead_key, kind, from_addr, message_id, received_at, category) VALUES (?, ?, 'Agencies', 'lead.test|c@lead.test', 'reply', 'c@lead.test', '<r1>', ?, 'interested')`, mb, c, ago(1));
  run(`INSERT INTO replies (mailbox_id, email_id, lead_tab, lead_key, kind, from_addr, message_id, received_at, category) VALUES (?, ?, 'Agencies', 'lead.test|g@lead.test', 'reply', 'g@lead.test', '<r2>', ?, 'out_of_office')`, mb, g, ago(1));
  addSuppression("e@lead.test", "manual");

  // Line-up: eligible 3-7 days, oldest first when Fit is unknown
  let lu = (await fu.lineup()).mailboxes.find((m) => m.mailboxId === mb)!;
  assert.deepEqual(lu.entries.map((e) => e.emailId), [d, a, g]);
  assert.equal(lu.entries[0].lastChance, true);
  assert.equal(lu.cut, 2);

  // manual move: g to the top, sticks
  await fu.moveInLineup(g, "up");
  await fu.moveInLineup(g, "up");
  lu = (await fu.lineup()).mailboxes.find((m) => m.mailboxId === mb)!;
  assert.deepEqual(lu.entries.map((e) => e.emailId), [g, d, a]);

  // prepare drafts the top 2 (the cut); no LLM → drafts carry the error, nothing sends
  assert.equal(await fu.prepareFollowups(), 2);
  await draftsSettled();
  const drafts = all<{ id: number; parent_email_id: number; status: string; subject: string; body: string; last_error: string | null; prepared: number }>(
    "SELECT * FROM emails WHERE kind = 'followup' ORDER BY id",
  );
  assert.deepEqual(drafts.map((x) => x.parent_email_id), [g, d]);
  assert.ok(drafts.every((x) => x.status === "draft" && x.prepared === 1 && /Drafting failed/.test(x.last_error ?? "")));
  assert.equal(drafts[0].subject, "Re: quick one");
  assert.equal(fu.confirmFollowups("all"), 0, "empty drafts can't be confirmed");
  lu = (await fu.lineup()).mailboxes.find((m) => m.mailboxId === mb)!;
  assert.deepEqual(lu.entries.map((e) => e.emailId), [a], "drafted ones leave the Line-up");
  assert.equal(lu.cut, 0, "share is taken by the pending drafts");

  // one Follow-up per Lead
  assert.throws(() => manualFollowup(g, "hand-typed"), /already has a Follow-up/);

  // edit + confirm → scheduled inside the sending window, then sent in the original thread
  run("UPDATE emails SET body = 'quick nudge on this' WHERE kind = 'followup'");
  assert.equal(fu.confirmFollowups("all"), 2);
  const sched = all<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE kind = 'followup' AND status = 'scheduled'");
  assert.equal(sched.length, 2);
  for (const s of sched) {
    const pktMin = ((new Date(s.scheduled_at).getTime() + 5 * 3_600_000) % DAY) / 60_000;
    assert.ok(pktMin >= 13 * 60 && pktMin <= 22 * 60, `in the 13:00-22:00 PKT window (${s.scheduled_at})`);
  }

  // confirming for tomorrow lands in tomorrow's window, never today's
  const [one] = all<{ id: number }>("SELECT id FROM emails WHERE kind = 'followup' AND status = 'scheduled' ORDER BY id LIMIT 1");
  fu.unconfirmFollowup(one.id);
  const now = new Date();
  assert.equal(fu.confirmFollowups([one.id], now, "tomorrow"), 1);
  const t = get<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE id = ?", one.id)!;
  const tomorrowStart = pktDayStart(now).getTime() + DAY;
  assert.ok(Date.parse(t.scheduled_at) >= tomorrowStart + 13 * 3_600_000 && Date.parse(t.scheduled_at) <= tomorrowStart + 22 * 3_600_000, `tomorrow 13:00-22:00 PKT (${t.scheduled_at})`);
  // a custom interval: only inside it
  fu.unconfirmFollowup(one.id);
  const tomorrowKey = pktDateKey(new Date(now.getTime() + DAY));
  assert.equal(fu.confirmFollowups([one.id], now, { date: tomorrowKey, from: "15:00", to: "16:30" }), 1);
  const cu = get<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE id = ?", one.id)!;
  assert.ok(Date.parse(cu.scheduled_at) >= tomorrowStart + 15 * 3_600_000 && Date.parse(cu.scheduled_at) <= tomorrowStart + 16.5 * 3_600_000, `custom 15:00-16:30 PKT (${cu.scheduled_at})`);
  fu.unconfirmFollowup(one.id);
  assert.throws(() => fu.sendInterval({ date: tomorrowKey, from: "16:00", to: "15:00" }, now), /end after/);
  assert.throws(() => fu.sendInterval({ date: pktDateKey(new Date(now.getTime() - DAY)), from: "10:00", to: "11:00" }, now), /already passed/);
  assert.throws(() => fu.confirmFollowups([one.id], now, { date: pktDateKey(new Date(now.getTime() + 10 * DAY)), from: "10:00", to: "11:00" }), /would expire/);
  fu.unconfirmFollowup(one.id);
  assert.equal(fu.confirmFollowups([one.id]), 1);

  // archiving the Campaign doesn't stop Follow-ups
  setState(cid, "archive");
  run("UPDATE emails SET scheduled_at = ? WHERE kind = 'followup' AND status = 'scheduled'", ago(0.01));
  await sendDue();
  await sendDue();
  const sentFu = all<{ status: string }>("SELECT status FROM emails WHERE kind = 'followup' AND status = 'sent'");
  assert.equal(sentFu.length, 2);
  const msg = received.find((m) => m.to && JSON.stringify(m.to).includes("g@lead.test"))!;
  assert.equal(msg.inReplyTo, "<first-g@lead.test>");
  assert.equal(msg.subject, "Re: quick one");
  assert.ok(all<{ updates: string }>("SELECT updates FROM sheet_writes").some((w) => w.updates.includes("followup_sent")));

  // Hard cap set: share (2) used → a third Follow-up today moves to tomorrow's window
  const mf = manualFollowup(a, "hand-typed bump");
  await sendDue();
  const deferred = get<{ status: string; scheduled_at: string; deferrals: number }>("SELECT * FROM emails WHERE id = ?", mf)!;
  assert.equal(deferred.status, "scheduled");
  assert.equal(deferred.deferrals, 1);
  assert.ok(new Date(deferred.scheduled_at).getTime() > Date.now() + 3_600_000);

  // first emails: Hard cap 2 already reached today → a due first email moves to tomorrow
  updateMailbox(mb, { daily_limit: 2, followup_share: 2, hard_cap: 2 });
  const cid2 = createCampaign("Second");
  setCampaignMailboxes(cid2, [mb]);
  run("UPDATE campaigns SET status = 'running' WHERE id = ?", cid2);
  const first = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, to_addr, subject, body, status, scheduled_at)
     VALUES (?, ?, 'first', 'Agencies', 'lead.test|h', 'h@lead.test', 's', 'b', 'scheduled', ?)`,
    cid2, mb, ago(0.01),
  ).lastInsertRowid;
  await sendDue();
  assert.equal(get<{ deferrals: number }>("SELECT deferrals FROM emails WHERE id = ?", first)!.deferrals, 1);
  assert.throws(() => updateMailbox(mb, { daily_limit: 10, followup_share: 11 }), /Follow-up share/);
  assert.throws(() => updateMailbox(mb, { hard_cap: 0 }), /Hard cap/);

  // no Hard cap: over the Daily limit it still sends (the limit only warns)
  updateMailbox(mb, { hard_cap: null });
  run("UPDATE emails SET scheduled_at = ? WHERE id = ?", ago(0.01), first);
  await sendDue();
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", first)!.status, "sent");
  const { overDailyLimit } = await import("../lib/dailyLimit.ts");
  const over = overDailyLimit(all("SELECT id, email, daily_limit, hard_cap FROM mailboxes WHERE id = ?", mb), new Date());
  assert.equal(over.length, 1);
  assert.ok(over[0].planned > over[0].limit);
});

test("a Campaign never confirms a Follow-up, and stuck ones go back to review", () => {
  const mb = createMailbox({ email: "maaz@guard.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid = createCampaign("Guard");
  setCampaignMailboxes(cid, [mb]);
  const first = sentFirst(cid, mb, "guard@lead.test", 4);

  // a prepared Follow-up draft sits in the same Campaign's Drafts list
  const fuid = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, prepared)
     VALUES (?, ?, 'followup', ?, 'Agencies', 'lead.test|guard@lead.test', 'Org', 'guard', 'guard@lead.test', 'Re: quick one', 'bumping this', 'draft', 1)`,
    cid, mb, first,
  ).lastInsertRowid;
  const firstDraft = run(
    `INSERT INTO emails (campaign_id, kind, lead_tab, lead_key, to_addr, subject, body, status)
     VALUES (?, 'first', 'Agencies', 'lead.test|new@lead.test', 'new@lead.test', 's', 'b', 'draft')`,
    cid,
  ).lastInsertRowid;

  // confirming the Campaign only takes the first email; the Follow-up stays a Draft for its own module
  assert.equal(confirm(cid, "all"), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", firstDraft)!.status, "confirmed");
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fuid)!.status, "draft");

  // one left 'confirmed' by an older build never gets a time: the scheduler puts it back for review
  run("UPDATE emails SET status = 'confirmed', scheduled_at = NULL WHERE id = ?", fuid);
  assert.equal(fu.repairFollowups(), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fuid)!.status, "draft");
  assert.equal(fu.repairFollowups(), 0);
});

test("removal, restore, expiry and the daily 10:00 run", async () => {
  const mb = createMailbox({ email: "maaz@gmail.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid = createCampaign("Expiry");
  setCampaignMailboxes(cid, [mb]);
  const x = sentFirst(cid, mb, "x@lead.test", 4);
  const y = sentFirst(cid, mb, "y@lead.test", 5);

  // daily run: not before 10:00 PKT (05:00 UTC), once per Pakistan day
  const day = new Date();
  const at = (utcH: number) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), utcH, 30));
  assert.equal(await fu.runDailyPreparation(at(4)), null, "09:30 PKT: too early");
  const n = await fu.runDailyPreparation(at(6));
  assert.ok(typeof n === "number");
  assert.equal(await fu.runDailyPreparation(at(8)), null, "already ran today");
  await draftsSettled();

  const fx = get<{ id: number; status: string }>("SELECT * FROM emails WHERE kind = 'followup' AND parent_email_id = ?", x)!;
  assert.equal(fx.status, "draft");

  // remove: cancels the waiting draft, lists it under Removed, never offered again
  fu.removeFromFollowup(x);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fx.id)!.status, "cancelled");
  let lu = await fu.lineup();
  assert.ok(lu.removed.some((e) => e.emailId === x));
  assert.ok(!lu.mailboxes.find((m) => m.mailboxId === mb)!.entries.some((e) => e.emailId === x));
  fu.restoreToFollowup(x);
  lu = await fu.lineup();
  assert.ok(lu.mailboxes.find((m) => m.mailboxId === mb)!.entries.some((e) => e.emailId === x), "back in the Line-up");

  // expiry: once y's first email is 8 days old its unsent Follow-up is cancelled
  const fy = get<{ id: number }>("SELECT id FROM emails WHERE kind = 'followup' AND parent_email_id = ?", y)!;
  run("UPDATE emails SET sent_at = ? WHERE id = ?", ago(8.1), y);
  assert.equal(fu.expireFollowups(), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fy.id)!.status, "cancelled");
  assert.throws(() => fu.restoreToFollowup(y), /Not|Too old/);
});
