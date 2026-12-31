// End-to-end flow against a local SMTP server: confirm → schedule → send → follow-up in thread →
// reply / out-of-office / bounce handling. Sheets and LLM are not configured, so sheet writes
// stay queued (and are asserted as queued) and replies stay unclassified.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-flow-"));
process.env.DATA_DIR = dir;
process.env.APP_SECRET = "flow-test-secret-0123456789";
delete process.env.SHEET_ID;

const { all, get, run } = await import("../lib/db.ts");
const { createMailbox, getMailbox, listMailboxes, updateMailbox } = await import("../lib/mailboxes.ts");
const { imapAuth } = await import("../lib/mail.ts");
const { createCampaign, setCampaignMailboxes, confirm, schedule, manualFollowup, updateCampaign, getCampaign, campaignMailboxIds, discardAllDrafts, forgetLeads, pickAbVariants } = await import("../lib/campaigns.ts");
const { sendDue } = await import("../lib/sender.ts");
const { processInbound } = await import("../lib/replies.ts");
const { isSuppressed } = await import("../lib/suppression.ts");

const received: ParsedMail[] = [];
let server: SMTPServer;
let port = 0;

before(async () => {
  server = new SMTPServer({
    secure: false,
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    onAuth: (_a, _s, cb) => cb(null, { user: "ok" }),
    onRcptTo: (addr, _s, cb) => (addr.address.startsWith("reject") ? cb(Object.assign(new Error("No such user"), { responseCode: 550 })) : cb()),
    onData: (stream, _s, cb) => {
      simpleParser(stream).then((m) => { received.push(m); cb(); }, cb);
    },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.server.address() as { port: number }).port;
});

after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

function seedEmail(campaignId: number, to: string, key: string) {
  return run(
    `INSERT INTO emails (campaign_id, kind, lead_tab, lead_key, lead_row, lead_org, lead_name, to_addr, subject, body, status)
     VALUES (?, 'first', 'Gulf Marketplaces', ?, 5, 'Org', 'Name', ?, 'Hatem, a quick chat', 'Hi there', 'draft')`,
    campaignId, key, to,
  ).lastInsertRowid;
}

const raw = (s: string) => simpleParser(s.replace(/\n/g, "\r\n"));

test("full send → follow-up → reply / OOO / bounce flow", async () => {
  const mb1 = createMailbox({ email: "maaz@synconnekt.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const mb2 = createMailbox({ email: "maaz@gmail.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid = createCampaign("Flow");
  setCampaignMailboxes(cid, [mb1, mb2]);

  // a Mailbox can serve several campaigns
  const other = createCampaign("Other");
  setCampaignMailboxes(other, [mb1]);
  assert.deepEqual(campaignMailboxIds(other), [mb1]);

  // copy: the Drafting brief (incl. subjects) goes to the new Campaign; Mailboxes and status don't
  updateCampaign(cid, { method: "example", example_email: "Hi Sam", example_subject: "quick one Sam", subject_guide: "hey {first name}", model_emails: ["m1"] });
  const copy = getCampaign(createCampaign("Flow copy", cid));
  assert.deepEqual(
    [copy.name, copy.method, copy.example_email, copy.example_subject, copy.subject_guide, copy.model_emails, copy.status],
    ["Flow copy", "example", "Hi Sam", "quick one Sam", "hey {first name}", '["m1"]', "setup"],
  );
  assert.deepEqual(campaignMailboxIds(copy.id), []);

  const ids = ["a@lead.test", "b@lead.test", "c@lead.test", "reject@lead.test"].map((to, i) => seedEmail(cid, to, `lead.test|${i}`));
  assert.equal(confirm(cid, "all"), 4);
  const split = all<{ mailbox_id: number; n: number }>("SELECT mailbox_id, COUNT(*) n FROM emails GROUP BY mailbox_id");
  assert.deepEqual(split.map((s) => s.n), [2, 2], "equal split across Mailboxes");

  const r = schedule(cid, new Date(Date.now() - 1000).toISOString(), new Date(Date.now() + 3600_000).toISOString(), false);
  assert.ok(r.applied);
  run("UPDATE emails SET scheduled_at = ? WHERE status = 'scheduled'", new Date(Date.now() - 1000).toISOString());

  // one send per Mailbox per tick
  await sendDue();
  assert.equal(all("SELECT id FROM emails WHERE status IN ('sent','bounced')").length, 2);
  await sendDue();
  const statuses = Object.fromEntries(all<{ to_addr: string; status: string }>("SELECT to_addr, status FROM emails").map((e) => [e.to_addr, e.status]));
  assert.equal(statuses["a@lead.test"], "sent");
  assert.equal(statuses["reject@lead.test"], "bounced", "5xx at RCPT is a bounce, not retried");
  assert.ok(isSuppressed("reject@lead.test"));
  assert.equal(received.length, 3);
  assert.ok(get<{ n: number }>("SELECT COUNT(*) n FROM sheet_writes")!.n >= 3, "email_sent ticks are queued for the sheet");

  // manual follow-up goes out from the same Mailbox, in the same thread, even if the campaign is paused
  const first = get<{ id: number; message_id: string; mailbox_id: number }>("SELECT * FROM emails WHERE to_addr = 'a@lead.test'")!;
  run("UPDATE campaigns SET status = 'paused' WHERE id = ?", cid);
  const fid = manualFollowup(first.id, "just bumping this");
  await sendDue();
  const fu = get<{ status: string; mailbox_id: number; subject: string }>("SELECT * FROM emails WHERE id = ?", fid)!;
  assert.equal(fu.status, "sent");
  assert.equal(fu.mailbox_id, first.mailbox_id);
  assert.equal(fu.subject, "Re: Hatem, a quick chat");
  const fuMsg = received[received.length - 1];
  assert.equal(fuMsg.inReplyTo, first.message_id);
  assert.ok(String(fuMsg.references).includes(first.message_id));
  assert.ok(all<{ updates: string }>("SELECT updates FROM sheet_writes").some((w) => w.updates.includes("followup_sent")));

  const mbRow = get<import("../lib/db.ts").MailboxRow>("SELECT * FROM mailboxes WHERE id = ?", mb1)!;
  const own = new Set(["maaz@synconnekt.test", "maaz@gmail.test"]);

  // out-of-office: recorded, not a Reply, nothing ticked
  await processInbound(mbRow, await raw(`From: B <b@lead.test>\nTo: maaz@synconnekt.test\nSubject: Out of office\nAuto-Submitted: auto-replied\nMessage-ID: <ooo1@lead.test>\n\nAway until Monday`), 1, own);
  const ooo = get<{ kind: string; category: string }>("SELECT * FROM replies WHERE message_id = '<ooo1@lead.test>'")!;
  assert.equal(ooo.category, "out_of_office");
  assert.ok(!all<{ updates: string }>("SELECT updates FROM sheet_writes WHERE lead_key = 'lead.test|1'").some((w) => w.updates.includes("email_reply")));

  // pending follow-up for C gets cancelled when C replies
  const cFirst = get<{ id: number }>("SELECT id FROM emails WHERE to_addr = 'c@lead.test'")!;
  const pending = manualFollowup(cFirst.id, "later bump");
  run("UPDATE emails SET scheduled_at = ? WHERE id = ?", new Date(Date.now() + 86_400_000).toISOString(), pending);
  await processInbound(mbRow, await raw(`From: C <C@Lead.test>\nTo: maaz@synconnekt.test\nSubject: Re: Hatem, a quick chat\nMessage-ID: <rep1@lead.test>\n\nyes send the video`), 2, own);
  const rep = get<{ kind: string; category: string | null }>("SELECT * FROM replies WHERE message_id = '<rep1@lead.test>'")!;
  assert.equal(rep.kind, "reply");
  assert.equal(rep.category, null, "no LLM configured → unclassified");
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", pending)!.status, "cancelled");
  assert.ok(all<{ updates: string }>("SELECT updates FROM sheet_writes WHERE lead_key = 'lead.test|2'").some((w) => w.updates.includes("email_reply")));

  // the same message seen twice is stored once
  await processInbound(mbRow, await raw(`From: C <c@lead.test>\nTo: maaz@synconnekt.test\nSubject: Re: x\nMessage-ID: <rep1@lead.test>\n\nyes`), 3, own);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM replies WHERE message_id = '<rep1@lead.test>'")!.n, 1);

  // a reply from another address at a different domain still matches through the thread headers
  const aFirst = get<{ id: number; message_id: string }>("SELECT id, message_id FROM emails WHERE to_addr = 'a@lead.test' AND kind = 'first'")!;
  await processInbound(mbRow, await raw(`From: Dr X <dr.x@other-domain.test>\nTo: maaz@synconnekt.test\nSubject: Re: Hatem, a quick chat\nMessage-ID: <rep2@other-domain.test>\nIn-Reply-To: ${aFirst.message_id}\nReferences: ${aFirst.message_id}\n\nSounds good!`), 7, own);
  const threaded = get<{ kind: string; email_id: number }>("SELECT * FROM replies WHERE message_id = '<rep2@other-domain.test>'")!;
  assert.equal(threaded.kind, "reply");
  assert.equal(threaded.email_id, aFirst.id, "matched to the email we sent, not the sender address");
  assert.ok(all<{ updates: string }>("SELECT updates FROM sheet_writes WHERE lead_key = 'lead.test|0'").some((w) => w.updates.includes("email_reply")));

  // someone else at the same company domain is flagged, not counted
  await processInbound(mbRow, await raw(`From: Boss <boss@lead.test>\nTo: maaz@synconnekt.test\nSubject: hello\nMessage-ID: <flag1@lead.test>\n\nwho are you`), 4, own);
  assert.equal(get<{ kind: string }>("SELECT kind FROM replies WHERE message_id = '<flag1@lead.test>'")!.kind, "flagged");

  // DSN bounce for B → bounced + suppressed
  await processInbound(mbRow, await raw(`From: Mail Delivery Subsystem <mailer-daemon@mx.test>\nTo: maaz@synconnekt.test\nSubject: Delivery Status Notification (Failure)\nMessage-ID: <dsn1@mx.test>\n\nFinal-Recipient: rfc822; b@lead.test\nAction: failed\nStatus: 5.1.1`), 5, own);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE to_addr = 'b@lead.test' AND kind = 'first'")!.status, "bounced");
  assert.ok(isSuppressed("b@lead.test"));

  // mail from our own Mailboxes is ignored
  await processInbound(mbRow, await raw(`From: maaz@gmail.test\nTo: maaz@synconnekt.test\nSubject: test\nMessage-ID: <own@x>\n\nhi`), 6, own);
  assert.equal(get("SELECT 1 FROM replies WHERE message_id = '<own@x>'"), undefined);
});

test("Scheduling only times the emails that have no time yet", () => {
  const mb = createMailbox({ email: "maaz@incremental.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid = createCampaign("Incremental");
  setCampaignMailboxes(cid, [mb]);
  const a = seedEmail(cid, "i1@lead.test", "lead.test|i1");
  const b = seedEmail(cid, "i2@lead.test", "lead.test|i2");
  assert.equal(confirm(cid, "all"), 2);
  const firstStart = new Date(Date.now() + 3_600_000);
  const firstEnd = new Date(Date.now() + 7_200_000);
  assert.ok(schedule(cid, firstStart.toISOString(), firstEnd.toISOString(), true).applied);
  const timeOf = (id: number) => get<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE id = ?", id)!.scheduled_at;
  const [aTime, bTime] = [timeOf(a), timeOf(b)];

  // a new confirmed email joins the queue later on
  const c = seedEmail(cid, "i3@lead.test", "lead.test|i3");
  run("UPDATE emails SET status = 'confirmed', mailbox_id = ? WHERE id = ?", mb, c);
  const laterStart = new Date(Date.now() + 86_400_000);
  const laterEnd = new Date(laterStart.getTime() + 3_600_000);
  const r2 = schedule(cid, laterStart.toISOString(), laterEnd.toISOString(), true);
  assert.ok(r2.applied);
  assert.equal(r2.count, 1, "only the email with no time is scheduled");
  assert.equal(timeOf(a), aTime, "an already scheduled email keeps its time");
  assert.equal(timeOf(b), bTime);
  const cTime = Date.parse(timeOf(c));
  assert.ok(cTime >= laterStart.getTime() && cTime <= laterEnd.getTime(), "the new one lands in the new period");
  const period = getCampaign(cid);
  assert.ok(Date.parse(period.period_start!) <= firstStart.getTime() && Date.parse(period.period_end!) >= laterEnd.getTime() - 1000, "the period widens instead of being replaced");

  // nothing left without a time: refuses rather than reshuffling
  assert.throws(() => schedule(cid, laterStart.toISOString(), laterEnd.toISOString(), true), /already scheduled/);

  // scheduling never unpauses
  run("UPDATE campaigns SET status = 'paused' WHERE id = ?", cid);
  const r3 = schedule(cid, laterStart.toISOString(), laterEnd.toISOString(), true, true);
  assert.equal(r3.count, 3, "includeScheduled moves everything");
  assert.equal(r3.status, "paused");
  assert.equal(getCampaign(cid).status, "paused");
  assert.notEqual(timeOf(a), aTime);
});

test("Discard all drafts, and forgetting deleted Leads", () => {
  const cid = createCampaign("Discard");
  seedEmail(cid, "d1@lead.test", "lead.test|d1");
  seedEmail(cid, "d2@lead.test", "lead.test|d2");
  const kept = seedEmail(cid, "d3@lead.test", "lead.test|d3");
  run("UPDATE emails SET status = 'confirmed' WHERE id = ?", kept);
  assert.equal(discardAllDrafts(cid), 2);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM emails WHERE campaign_id = ?", cid)!.n, 1, "confirmed ones stay");

  // deleting a Lead from the sheet cancels its unsent emails and drops pending sheet ticks
  run("INSERT INTO sheet_writes (lead_tab, lead_key, lead_row, updates) VALUES ('Gulf Marketplaces', 'lead.test|d3', 5, '{}')");
  assert.equal(forgetLeads("Gulf Marketplaces", ["lead.test|d3"]), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", kept)!.status, "cancelled");
  assert.equal(get("SELECT 1 FROM sheet_writes WHERE lead_key = 'lead.test|d3'"), undefined);
});

test("Weighted mailbox split (60:40) and changing split anytime", () => {
  const mbA = createMailbox({ email: "split-a@test.local", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const mbB = createMailbox({ email: "split-b@test.local", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid = createCampaign("SplitTest");
  setCampaignMailboxes(cid, [mbA, mbB], { [mbA]: 60, [mbB]: 40 });

  for (let i = 0; i < 10; i++) seedEmail(cid, `s${i}@lead.test`, `lead.test|s${i}`);
  assert.equal(confirm(cid, "all"), 10);
  const countByMb = () => Object.fromEntries(
    all<{ mailbox_id: number; n: number }>("SELECT mailbox_id, COUNT(*) AS n FROM emails WHERE campaign_id = ? GROUP BY mailbox_id", cid)
      .map((r) => [r.mailbox_id, r.n]),
  );
  assert.deepEqual(countByMb(), { [mbA]: 6, [mbB]: 4 }, "60:40 split over 10 drafts -> 6 and 4");

  // changing split anytime rebalances confirmed (unscheduled) emails immediately
  setCampaignMailboxes(cid, [mbA, mbB], { [mbA]: 80, [mbB]: 20 });
  assert.deepEqual(countByMb(), { [mbA]: 8, [mbB]: 2 }, "updating to 80:20 rebalances confirmed emails to 8 and 2");

  // 3-mailbox split after heavy historical sent emails on 1 mailbox must still divide new batches across all 3
  const mbC = createMailbox({ email: "split-c@test.local", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1 });
  const cid3 = createCampaign("ThreeMailboxAfterHistory");
  setCampaignMailboxes(cid3, [mbA]);
  for (let i = 0; i < 30; i++) {
    run(
      `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, sent_at)
       VALUES (?, ?, 'first', 'Healthcare Clinics', ?, 'Org', 'Lead', ?, 'hi', 'body', 'sent', datetime('now'))`,
      cid3, mbA, `hist.test|h${i}`, `h${i}@hist.test`,
    );
  }
  setCampaignMailboxes(cid3, [mbA, mbB, mbC], { [mbA]: 34, [mbB]: 33, [mbC]: 33 });
  for (let i = 0; i < 9; i++) seedEmail(cid3, `new${i}@hist.test`, `hist.test|n${i}`);
  assert.equal(confirm(cid3, "all"), 9);
  const confirmedByMb = Object.fromEntries(
    all<{ mailbox_id: number; n: number }>(
      "SELECT mailbox_id, COUNT(*) AS n FROM emails WHERE campaign_id = ? AND status = 'confirmed' GROUP BY mailbox_id",
      cid3,
    ).map((r) => [r.mailbox_id, r.n]),
  );
  assert.deepEqual(confirmedByMb, { [mbA]: 3, [mbB]: 3, [mbC]: 3 }, "all 3 mailboxes get equal share despite 30 historical sent emails on mbA");

  // pickAbVariants randomly splits 50/50 within a batch (never stuck on B)
  const batch10 = pickAbVariants(10);
  assert.equal(batch10.filter((v) => v === "A").length, 5);
  assert.equal(batch10.filter((v) => v === "B").length, 5);
  assert.deepEqual(pickAbVariants(1, () => 0.1), ["A"]);
  assert.deepEqual(pickAbVariants(1, () => 0.9), ["B"]);
});

test("Separate IMAP credentials: create, mask in list, preserve on edit, clear on disable", () => {
  // validation when separate_imap is enabled
  assert.throws(
    () => createMailbox({ email: "bad1@smtp.test", password: "smtp-pw", smtp_host: "smtp.a.test", imap_host: "imap.b.test", separate_imap: true, imap_username: "", imap_password: "imap-pw" }),
    /IMAP email is required/,
  );
  assert.throws(
    () => createMailbox({ email: "bad2@smtp.test", password: "smtp-pw", smtp_host: "smtp.a.test", imap_host: "imap.b.test", separate_imap: true, imap_username: "inbox@imap.test", imap_password: "" }),
    /IMAP password/,
  );

  // create with separate IMAP credentials
  const id = createMailbox({
    email: "sender@smtp.test",
    password: "smtp-secret",
    smtp_host: "smtp.hostinger.com",
    imap_host: "imap.gmail.com",
    separate_imap: true,
    imap_username: "inbox@gmail.test",
    imap_password: "gmail-app-password",
  });

  const row = getMailbox(id)!;
  assert.deepEqual(imapAuth(row), { user: "inbox@gmail.test", pass: "gmail-app-password" });

  const pub = listMailboxes().find((m) => m.id === id)!;
  assert.equal(pub.imap_username, "inbox@gmail.test");
  assert.equal(pub.has_imap_password, true);
  assert.equal("imap_password_enc" in pub, false, "encrypted IMAP password must never be exposed");
  assert.equal("password_enc" in pub, false, "encrypted SMTP password must never be exposed");

  // editing without re-entering IMAP password preserves the stored one
  updateMailbox(id, { separate_imap: true, imap_username: "inbox2@gmail.test" });
  assert.deepEqual(imapAuth(getMailbox(id)!), { user: "inbox2@gmail.test", pass: "gmail-app-password" });

  // disabling separate IMAP falls back to SMTP credentials
  updateMailbox(id, { separate_imap: false });
  const cleared = getMailbox(id)!;
  assert.equal(cleared.imap_username, null);
  assert.equal(cleared.imap_password_enc, null);
  assert.deepEqual(imapAuth(cleared), { user: "sender@smtp.test", pass: "smtp-secret" });
  assert.equal(listMailboxes().find((m) => m.id === id)!.has_imap_password, false);

  // re-enabling separate IMAP requires a new IMAP password since the old one was cleared
  assert.throws(
    () => updateMailbox(id, { separate_imap: true, imap_username: "inbox@gmail.test" }),
    /IMAP password/,
  );
});

test("Shared IMAP inbox attributes reply to the original sending mailbox and never duplicates it", async () => {
  const gmailMbId = createMailbox({ email: "owner@gmail.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "imap.gmail.test", imap_port: 993 });
  const customMbId = createMailbox({
    email: "owner@maazahmad.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false,
    imap_host: "imap.gmail.test", imap_port: 993, separate_imap: true, imap_username: "owner@gmail.test", imap_password: "pw",
  });
  const cid = createCampaign("SharedImapTest");
  const sentId = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, sent_at, message_id)
     VALUES (?, ?, 'first', 'AI Startups', 'shared.test|alex', 'SharedCo', 'Alex', 'alex@shared.test', 'hi alex', 'hello', 'sent', datetime('now'), '<orig-shared@gmail.test>')`,
    cid, gmailMbId,
  ).lastInsertRowid;

  const parsed = await simpleParser(
    "From: alex@shared.test\r\nTo: owner@gmail.test\r\nSubject: Re: hi alex\r\nMessage-ID: <reply-shared-1@shared.test>\r\nIn-Reply-To: <orig-shared@gmail.test>\r\n\r\nSounds great, let's chat!",
  );
  const own = new Set(["owner@gmail.test", "owner@maazahmad.test"]);
  const customMb = getMailbox(customMbId)!;
  const gmailMb = getMailbox(gmailMbId)!;

  // Even if the custom-domain mailbox polls the shared IMAP inbox FIRST, the reply is attributed to gmailMbId
  await processInbound(customMb, parsed, 101, own);
  // And when gmailMb polls the same inbox SECOND, it does not create a duplicate
  await processInbound(gmailMb, parsed, 101, own);

  const rows = all<{ mailbox_id: number; email_id: number }>(
    "SELECT mailbox_id, email_id FROM replies WHERE message_id = '<reply-shared-1@shared.test>'",
  );
  assert.equal(rows.length, 1, "must record exactly one reply, not two");
  assert.equal(rows[0].mailbox_id, gmailMbId, "must attribute reply to the original sending mailbox");
  assert.equal(rows[0].email_id, sentId);
});
