// Tests for attachments, link embedding, signatures, test email, reply thread context,
// follow-up original email preview, auto business-hours timezone scheduling, and A/B testing.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-features-"));
process.env.DATA_DIR = dir;
process.env.APP_SECRET = "features-test-secret-0123456789";
delete process.env.SHEET_ID;

const { run, get } = await import("../lib/db.ts");
const { resolveTimezone, businessWindows, randomTimesInWindows } = await import("../lib/timezone.ts");
const { renderEmailContent, buildRaw } = await import("../lib/mail.ts");
const { createMailbox, getMailbox } = await import("../lib/mailboxes.ts");
const { saveAttachment, attachToCampaign, loadAttachmentsForEmail, deleteAttachment } = await import("../lib/attachments.ts");
const { createCampaign, updateCampaign, setCampaignMailboxes, briefOf, getCampaign, schedule, campaignDetail } = await import("../lib/campaigns.ts");
const { sendTestEmail } = await import("../lib/sender.ts");
const { listReplies } = await import("../lib/replies.ts");
const { followupReview, confirmFollowups, lineup, freezeLineup, unfreezeLineup, freezeFollowups, unfreezeFollowups, expireFollowups } = await import("../lib/followups.ts");
const { stats } = await import("../lib/stats.ts");
const { buildDraftMessages } = await import("../lib/prompts.ts");
const { savedLinks, setSavedLinks } = await import("../lib/settings.ts");
const { listPresets, createPreset, updatePreset, deletePreset, createFinderRun, updateFinderRun, listFinderRuns } = await import("../lib/finder.ts");

const received: ParsedMail[] = [];
let server: SMTPServer;
let port = 0;

before(async () => {
  server = new SMTPServer({
    secure: false,
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onAuth(_auth, _session, cb) { cb(null, { user: "ok" }); },
    onData(stream, _session, cb) {
      simpleParser(stream).then((m) => { received.push(m); cb(); }, cb);
    },
  });
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", () => res()));
  port = (server.server.address() as { port: number }).port;
});

after(async () => {
  await new Promise<void>((res) => server.close(() => res()));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows SQLite lock */ }
});

test("resolveTimezone maps US, AU, Gulf, UK, Pakistan states/cities accurately", () => {
  assert.equal(resolveTimezone("Austin, TX").tz, "America/Chicago");
  assert.equal(resolveTimezone("San Francisco, CA").tz, "America/Los_Angeles");
  assert.equal(resolveTimezone("New York, NY").tz, "America/New_York");
  assert.equal(resolveTimezone("Denver, CO").tz, "America/Denver");
  assert.equal(resolveTimezone("Phoenix, AZ").tz, "America/Phoenix");
  assert.equal(resolveTimezone("Honolulu, HI").tz, "Pacific/Honolulu");
  assert.equal(resolveTimezone("Anchorage, AK").tz, "America/Anchorage");
  assert.equal(resolveTimezone("Sydney, NSW, Australia").tz, "Australia/Sydney");
  assert.equal(resolveTimezone("Perth, WA, Australia").tz, "Australia/Perth");
  assert.equal(resolveTimezone("Brisbane, QLD").tz, "Australia/Brisbane");
  assert.equal(resolveTimezone("Adelaide, SA, Australia").tz, "Australia/Adelaide");
  assert.equal(resolveTimezone("Darwin, NT, Australia").tz, "Australia/Darwin");
  assert.equal(resolveTimezone("Dubai, UAE").tz, "Asia/Dubai");
  assert.equal(resolveTimezone("Riyadh, Saudi Arabia").tz, "Asia/Riyadh");
  assert.equal(resolveTimezone("Doha, Qatar").tz, "Asia/Qatar");
  assert.equal(resolveTimezone("London, UK").tz, "Europe/London");
  assert.equal(resolveTimezone("Lahore, Pakistan").tz, "Asia/Karachi");
  assert.deepEqual(resolveTimezone("Not found", "Europe/London"), { tz: "Europe/London", matched: false });
});

test("businessWindows & randomTimesInWindows place every send inside 09:00-17:00 lead local time", () => {
  const start = new Date("2026-06-15T00:00:00Z");
  const end = new Date("2026-06-17T00:00:00Z");
  for (const tz of ["America/Los_Angeles", "America/New_York", "Australia/Sydney", "Australia/Perth", "Asia/Dubai", "Europe/London", "Asia/Karachi"]) {
    const wins = businessWindows(start, end, tz, 9, 17);
    assert.ok(wins.length >= 1, `expected business windows for ${tz}`);
    const times = randomTimesInWindows(6, wins);
    assert.equal(times.length, 6);
    for (const t of times) {
      assert.ok(t >= start && t <= end, `${tz}: time within overall period`);
      const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(t));
      assert.ok(hour >= 9 && hour < 17, `${tz}: expected local hour 9..16, got ${hour} (${t.toISOString()})`);
    }
  }
});

test("renderEmailContent keeps plain text pure without links and builds clean multipart HTML with links & signature", () => {
  const plain = renderEmailContent("Hey Ali,\n\nQuick question.", "Maaz");
  assert.equal(plain.html, undefined, "no HTML part when no links exist");
  assert.equal(plain.text, "Hey Ali,\n\nQuick question.\n\nMaaz");

  const linked = renderEmailContent("Check out [this 2-min Loom](https://loom.com/abc)!", "Maaz\n[Synconnekt](https://synconnekt.com)");
  assert.ok(linked.text.includes("this 2-min Loom (https://loom.com/abc)"));
  assert.ok(linked.text.includes("Synconnekt (https://synconnekt.com)"));
  assert.ok(linked.html?.includes('<a href="https://loom.com/abc">this 2-min Loom</a>'));
  assert.ok(linked.html?.includes('<a href="https://synconnekt.com">Synconnekt</a>'));
});

test("savedLinks persists and validates URLs", () => {
  assert.deepEqual(savedLinks(), []);
  setSavedLinks([{ label: "Calendar", url: "https://cal.com/maaz" }]);
  assert.deepEqual(savedLinks(), [{ label: "Calendar", url: "https://cal.com/maaz" }]);
  assert.throws(() => setSavedLinks([{ label: "Bad", url: "not-a-url" }]), /Invalid URL/);
});

test("attachments, signatures, link embedding, and sendTestEmail work end-to-end", async () => {
  const mbId = createMailbox({
    email: "sender@features.test",
    password: "pw",
    smtp_host: "127.0.0.1",
    smtp_port: port,
    smtp_secure: false,
    imap_host: "127.0.0.1",
    imap_port: 1,
    signature: "Maaz Ahmad\n[Portfolio](https://synconnekt.com)",
  });
  const cid = createCampaign("Attach & Link Campaign");
  setCampaignMailboxes(cid, [mbId]);

  const att = saveAttachment({
    name: "Deck",
    filename: "deck.pdf",
    mimeType: "application/pdf",
    content: Buffer.from("%PDF-1.4 fake pdf"),
  });
  attachToCampaign(cid, att.id, false);
  assert.equal(loadAttachmentsForEmail(cid, "first").length, 1);
  assert.equal(loadAttachmentsForEmail(cid, "followup").length, 0);
  attachToCampaign(cid, att.id, true);
  assert.equal(loadAttachmentsForEmail(cid, "followup").length, 1);

  const emailId = run(
    `INSERT INTO emails (campaign_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status)
     VALUES (?, 'first', 'Tab', 'k1', 'Acme', 'Ali', 'ali@acme.test', 'quick one', 'See [our deck](https://example.com/deck).', 'draft')`,
    cid,
  ).lastInsertRowid;

  const beforeCount = received.length;
  const res = await sendTestEmail(emailId, "me@myself.test");
  assert.equal(res.from, "sender@features.test");
  assert.equal(res.to, "me@myself.test");
  assert.equal(res.attachments, 1);
  assert.equal(received.length, beforeCount + 1);

  const msg = received[received.length - 1];
  assert.equal(msg.subject, "[TEST] quick one");
  assert.ok(String(msg.html).includes('<a href="https://example.com/deck">our deck</a>'));
  assert.ok(String(msg.html).includes('<a href="https://synconnekt.com">Portfolio</a>'));
  assert.equal(msg.attachments.length, 1);
  assert.equal(msg.attachments[0].filename, "deck.pdf");

  // Original draft must remain untouched in 'draft' status
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", emailId)!.status, "draft");

  // buildRaw respects pure plain-text when no signature & no links
  const mbPlain = getMailbox(createMailbox({
    email: "plain@features.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1,
  }))!;
  const { raw } = await buildRaw(mbPlain, { to: "x@y.test", subject: "hi", text: "plain only" });
  assert.equal(raw.toString("utf8").includes("text/html"), false);

  deleteAttachment(att.id);
});

test("A/B testing brief variants, auto-business-hours schedule, thread context, and steerable regen", () => {
  const mbId = createMailbox({
    email: "ab@features.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1,
  });
  const cid = createCampaign("AB Campaign");
  setCampaignMailboxes(cid, [mbId]);
  updateCampaign(cid, {
    subject_guide: "Subject A",
    offer: "Offer A",
    ab_enabled: true,
    variant_b: { method: "four_step", subject_guide: "Subject B", offer: "Offer B", personalisation: "", who_am_i: "", cta: "", example_email: "", example_subject: "", model_emails: [] },
  });

  const c = getCampaign(cid);
  assert.equal(briefOf(c, "A").subject_guide, "Subject A");
  assert.equal(briefOf(c, "B").subject_guide, "Subject B");

  // Steerable prompt includes extra instruction
  const msgs = buildDraftMessages(briefOf(c, "B"), { Organization: "Acme" }, "Maaz", "make it under 60 words");
  assert.ok(msgs[1].content.includes("make it under 60 words"));

  // Seed 2 confirmed leads in different time zones (New York & Dubai) and schedule with auto business hours
  const e1 = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, lead_location, variant, to_addr, subject, body, status)
     VALUES (?, ?, 'first', 'Tab', 'ab1', 'NY Co', 'Sam', 'New York, NY', 'A', 'sam@ny.test', 'hi', 'body', 'confirmed')`,
    cid, mbId,
  ).lastInsertRowid;
  const e2 = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, lead_location, variant, to_addr, subject, body, status)
     VALUES (?, ?, 'first', 'Tab', 'ab2', 'DXB Co', 'Omar', 'Dubai, UAE', 'B', 'omar@dxb.test', 'hi', 'body', 'confirmed')`,
    cid, mbId,
  ).lastInsertRowid;

  const start = new Date(Date.now() + 60_000);
  const end = new Date(start.getTime() + 48 * 3600_000);
  const sch = schedule(cid, start.toISOString(), end.toISOString(), true, false, { businessHours: true, fallbackTz: "Asia/Karachi" });
  assert.equal(sch.applied, true);

  const row1 = get<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE id = ?", e1)!;
  const row2 = get<{ scheduled_at: string }>("SELECT scheduled_at FROM emails WHERE id = ?", e2)!;
  const hNy = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date(row1.scheduled_at)));
  const hDxb = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Dubai", hour: "2-digit", hourCycle: "h23" }).format(new Date(row2.scheduled_at)));
  assert.ok(hNy >= 9 && hNy < 17, `NY lead scheduled at local hour ${hNy}`);
  assert.ok(hDxb >= 9 && hDxb < 17, `Dubai lead scheduled at local hour ${hDxb}`);

  // Mark both sent, add a reply to Variant B and a follow-up to Variant A
  run("UPDATE emails SET status = 'sent', sent_at = datetime('now') WHERE id IN (?, ?)", e1, e2);
  run(
    `INSERT INTO replies (mailbox_id, email_id, lead_tab, lead_key, lead_org, kind, from_addr, subject, body_text, message_id, received_at, category)
     VALUES (?, ?, 'Tab', 'ab2', 'DXB Co', 'reply', 'omar@dxb.test', 'Re: hi', 'Interested!', '<rep-ab2>', datetime('now'), 'interested')`,
    mbId, e2,
  );
  run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, prepared)
     VALUES (?, ?, 'followup', ?, 'Tab', 'ab1', 'NY Co', 'Sam', 'sam@ny.test', 'Re: hi', 'nudge', 'draft', 1)`,
    cid, mbId, e1,
  );

  // Reply thread context includes the original sent email
  const reps = listReplies("all");
  const rep = reps.find((r) => r.from_addr === "omar@dxb.test")!;
  assert.equal(rep.sent_emails.length, 1);
  assert.equal(rep.sent_emails[0].body, "body");

  // Follow-up review includes parent_body & parent_subject & resolved_tz, and autoTz schedules inside lead 9-5
  const fus = followupReview();
  const fu = fus.find((f) => f.parent_email_id === e1)!;
  assert.equal(fu.parent_body, "body");
  assert.equal(fu.parent_subject, "hi");
  assert.equal(fu.resolved_tz, "America/New_York");

  assert.equal(confirmFollowups([fu.id], new Date(), { autoTz: true, fallbackTz: "Asia/Karachi" }), 1);
  const fuRow = get<{ scheduled_at: string; status: string }>("SELECT scheduled_at, status FROM emails WHERE id = ?", fu.id)!;
  assert.equal(fuRow.status, "scheduled");
  const hFuNy = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date(fuRow.scheduled_at)));
  assert.ok(hFuNy >= 9 && hFuNy < 17, `NY follow-up scheduled at local hour ${hFuNy}`);

  // A/B stats appear in both stats() and campaignDetail()
  const st = stats();
  assert.ok(st.byVariant.some((r) => r.label.includes("Variant A") && r.sent === 1 && r.replied === 0));
  assert.ok(st.byVariant.some((r) => r.label.includes("Variant B") && r.sent === 1 && r.replied === 1 && r.positive === 1));
  const detail = campaignDetail(cid);
  assert.equal(detail.abStats.length, 2);
});

test("Campaign brief embedded links & campaign signature propagate to prompts and sent emails", async () => {
  const mbId = createMailbox({
    email: "campsig@features.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1,
    signature: "Fallback Mailbox Sig",
  });
  const cid = createCampaign("Sig Campaign");
  setCampaignMailboxes(cid, [mbId]);
  updateCampaign(cid, {
    offer: "Check out [my portfolio](https://maaz.dev) for demos.",
    signature: "Best,\nMaaz Ahmad\n[GitHub](https://github.com/Maaz2404)",
    rules: "Open with an operational signal from their site.",
    constraints: "Never use em-dashes. Keep under 80 words.",
  });

  const c = getCampaign(cid);
  const msgs = buildDraftMessages(briefOf(c), { Organization: "Mastra" }, "Maaz");
  assert.ok(msgs[1].content.includes("Keep those exact [anchor text](https://...) links verbatim"));
  assert.ok(msgs[1].content.includes("Do NOT include a closing sign-off"));
  assert.ok(msgs[1].content.includes("[GitHub](https://github.com/Maaz2404)"));
  assert.ok(msgs[1].content.includes("Required rules / MUST do"));
  assert.ok(msgs[1].content.includes("Open with an operational signal from their site."));
  assert.ok(msgs[1].content.includes("Hard constraints / Do NOT do"));
  assert.ok(msgs[1].content.includes("Never use em-dashes. Keep under 80 words."));

  const emailId = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status)
     VALUES (?, ?, 'first', 'Tab', 'sig1', 'Mastra', 'Abhi', 'abhi@mastra.test', 'hi', 'See [my portfolio](https://maaz.dev).', 'draft')`,
    cid, mbId,
  ).lastInsertRowid;

  const beforeCount = received.length;
  await sendTestEmail(emailId, "check@myself.test");
  assert.equal(received.length, beforeCount + 1);
  const msg = received[received.length - 1];
  assert.ok(String(msg.html).includes('<a href="https://maaz.dev">my portfolio</a>'));
  assert.ok(String(msg.html).includes('<a href="https://github.com/Maaz2404">GitHub</a>'));
  assert.equal(String(msg.text).includes("Fallback Mailbox Sig"), false, "campaign signature overrides mailbox signature");
});

test("ICP presets seed Healthcare Clinics & Specialty F&B Wholesalers and queue T3 Code finder runs", () => {
  const defaults = listPresets();
  assert.equal(defaults.length, 2);
  assert.equal(defaults[0].target_tab, "Healthcare Clinics");
  assert.equal(defaults[1].target_tab, "Specialty F&B Wholesalers");
  assert.equal(defaults[0].headcount_min, 5);
  assert.equal(defaults[0].headcount_max, 25);

  const custom = createPreset({
    name: "GCC Boutique Agencies",
    industry: "Performance marketing agencies",
    locations: "Dubai, Riyadh",
    headcount_min: 5,
    headcount_max: 20,
    est_revenue: "$500K-$2M",
    target_tab: "Agencies",
  });
  assert.equal(custom.target_tab, "Agencies");
  const updated = updatePreset(custom.id, { headcount_max: 15 });
  assert.equal(updated.headcount_max, 15);

  const r = createFinderRun({ presetId: defaults[0].id, batchSize: 60, budgetMode: "subpenny", extraNotes: "Dubai dental only" });
  assert.equal(r.status, "queued");
  assert.equal(r.batch_size, 60);
  assert.equal(r.target_tab, "Healthcare Clinics");
  assert.ok(r.prompt.includes("find 60 signal-verified leads"));
  assert.ok(r.prompt.includes("Dubai dental only"));
  assert.ok(r.prompt.includes("treg.google.maps.reviews:free"));
  assert.ok(r.prompt.includes("filtrat.people.email.verify.resolve_catchall:free"));
  assert.ok(r.prompt.includes("NEVER include unresolved catch-all"));

  const done = updateFinderRun(r.id, { status: "done", hot_count: 6, warm_count: 4, spend_usd: 0.08, summary: "10 leads added" });
  assert.equal(done.status, "done");
  assert.equal(done.hot_count, 6);
  assert.ok(done.completed_at);
  assert.ok(listFinderRuns().some((x) => x.id === r.id));

  deletePreset(custom.id);
});

test("Freezing Line-up and To-review follow-ups hides them until the reappear date without expiring", async () => {
  const mbId = createMailbox({
    email: "freeze@features.test", password: "pw", smtp_host: "127.0.0.1", smtp_port: port, smtp_secure: false, imap_host: "127.0.0.1", imap_port: 1,
  });
  const cid = createCampaign("Freeze Startups");
  setCampaignMailboxes(cid, [mbId]);

  const dec21 = new Date("2026-12-21T10:00:00+05:00");
  const dec17 = new Date("2026-12-17T10:00:00+05:00").toISOString(); // 4 days old on Dec 21
  const jan05 = new Date("2027-01-05T10:00:00+05:00");

  // 1) Line-up candidate (first email sent Dec 17)
  const lu1 = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, sent_at)
     VALUES (?, ?, 'first', 'AI Startups', 'fz1', 'FrozenCo', 'Alice', 'alice@frozenco.test', 'hi', 'body', 'sent', ?)`,
    cid, mbId, dec17,
  ).lastInsertRowid;
  // 2) Draft follow-up in To review (first email sent Dec 17)
  const p2 = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, sent_at)
     VALUES (?, ?, 'first', 'AI Startups', 'fz2', 'DraftFrozenCo', 'Bob', 'bob@draftfrozen.test', 'hi', 'body', 'sent', ?)`,
    cid, mbId, dec17,
  ).lastInsertRowid;
  const fu2 = run(
    `INSERT INTO emails (campaign_id, mailbox_id, kind, parent_email_id, lead_tab, lead_key, lead_org, lead_name, to_addr, subject, body, status, prepared)
     VALUES (?, ?, 'followup', ?, 'AI Startups', 'fz2', 'DraftFrozenCo', 'Bob', 'bob@draftfrozen.test', 'Re: hi', 'quick bump', 'draft', 1)`,
    cid, mbId, p2,
  ).lastInsertRowid;

  // Freeze both until 2027-01-05
  assert.equal(freezeLineup([lu1], "2027-01-05", dec21), 1);
  assert.equal(freezeFollowups([fu2], "2027-01-05", dec21), 1);

  // On Dec 21: hidden from active Line-up, shown in frozenLineup, doesn't count against pending quota
  const luDec21 = await lineup(dec21);
  const mbDec21 = luDec21.mailboxes.find((m) => m.mailboxId === mbId)!;
  assert.equal(mbDec21.entries.some((e) => e.emailId === lu1), false);
  assert.equal(mbDec21.pending, 0);
  assert.equal(luDec21.frozenLineup.some((e) => e.emailId === lu1 && e.frozenUntil === "2027-01-05"), true);

  // On Dec 28 (>8 days after Dec 17): frozen draft must NOT expire and must NOT be confirmed by confirmFollowups("all")
  const dec28 = new Date("2026-12-28T10:00:00+05:00");
  assert.equal(expireFollowups(dec28), 0);
  assert.equal(confirmFollowups("all", dec28, "today"), 0);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fu2)!.status, "draft");

  // On Jan 5: Line-up entry automatically reappears and draft can be confirmed
  const luJan05 = await lineup(jan05);
  const mbJan05 = luJan05.mailboxes.find((m) => m.mailboxId === mbId)!;
  assert.equal(mbJan05.entries.some((e) => e.emailId === lu1), true);
  assert.equal(luJan05.frozenLineup.some((e) => e.emailId === lu1), false);
  assert.equal(confirmFollowups([fu2], jan05, "today"), 1);
  assert.equal(get<{ status: string }>("SELECT status FROM emails WHERE id = ?", fu2)!.status, "scheduled");

  // Manual unfreeze works immediately
  assert.equal(freezeLineup([lu1], "2027-02-01", jan05), 1);
  assert.equal(unfreezeLineup([lu1], jan05), 1);
  const luAfterUnfreeze = await lineup(jan05);
  assert.equal(luAfterUnfreeze.mailboxes.find((m) => m.mailboxId === mbId)!.entries.some((e) => e.emailId === lu1), true);
  // unfreezeFollowups smoke check
  assert.equal(unfreezeFollowups([fu2], jan05), 1);
});
