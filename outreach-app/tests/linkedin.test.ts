import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeLinkedInUrl,
  parseLinkedInRows,
  dedupeLinkedInInputs,
  LINKEDIN_INTENT_PROMPT,
  LINKEDIN_QUEUE_HEADERS,
  LINKEDIN_SIGNALS,
  LINKEDIN_STATUSES,
  type LinkedInQueueItem,
} from "../lib/linkedinQueue.ts";

test("normalizeLinkedInUrl strips protocol, www, query params, hash, trailing slashes and lowercases", () => {
  assert.equal(
    normalizeLinkedInUrl("https://www.LinkedIn.com/in/Jane-Doe/?utm_source=feed#experience"),
    "linkedin.com/in/jane-doe",
  );
  assert.equal(
    normalizeLinkedInUrl("http://linkedin.com/in/JohnSmith///"),
    "linkedin.com/in/johnsmith",
  );
  assert.equal(
    normalizeLinkedInUrl("  www.linkedin.com/in/Alice-B?trk=public_post  "),
    "linkedin.com/in/alice-b",
  );
  assert.equal(
    normalizeLinkedInUrl("https://uk.linkedin.com/in/sam-lee/"),
    "uk.linkedin.com/in/sam-lee",
  );
});

test("normalizeLinkedInUrl rejects blanks, non-linkedin hosts, and bare root URLs", () => {
  assert.equal(normalizeLinkedInUrl(""), "");
  assert.equal(normalizeLinkedInUrl("   "), "");
  assert.equal(normalizeLinkedInUrl("https://example.com/in/jane"), "");
  assert.equal(normalizeLinkedInUrl("https://notlinkedin.com/in/jane"), "");
  assert.equal(normalizeLinkedInUrl("https://linkedin.com/"), "");
  assert.equal(normalizeLinkedInUrl("https://www.linkedin.com"), "");
  assert.equal(normalizeLinkedInUrl("not a url :: //"), "");
});

test("parseLinkedInRows maps reordered headers, preserves 1-based row numbers, and skips blank rows", () => {
  const reorderedHeader = [
    "Notes",
    "Status",
    "DM draft",
    "Warm-up comment",
    "Signal URL",
    "Signal summary",
    "Signal age",
    "Signal type",
    "LinkedIn URL",
    "Location",
    "Est. size / revenue",
    "Website",
    "Company",
    "Job title",
    "Name",
    "Date added",
  ];
  const row2 = [
    "Follow up Tuesday",
    "Warmed",
    "Quick A or B?",
    "Great point on response times.",
    "https://linkedin.com/posts/1",
    "Asked about missed calls",
    "12h",
    "Post Ask",
    "https://www.linkedin.com/in/sara-khan",
    "Dubai, UAE",
    "$4M / ~25 staff",
    "https://smileclinic.ae",
    "Smile Clinic",
    "Founder",
    "Sara Khan",
    "2026-12-31",
  ];
  const row4 = [
    "",
    "UnknownStatus",
    "Draft 2",
    "",
    "https://linkedin.com/posts/2",
    "Hiring receptionist",
    "20h",
    "Hiring",
    "https://linkedin.com/in/omar-ali",
    "Riyadh, KSA",
    "$6M / ~40 staff",
    "https://medgroup.sa",
    "Med Group",
    "COO",
    "Omar Ali",
    "2026-12-31",
  ];

  const items = parseLinkedInRows([reorderedHeader, row2, ["", "   ", ""], row4]);
  assert.equal(items.length, 2);

  assert.equal(items[0].row, 2);
  assert.equal(items[0].date_added, "2026-12-31");
  assert.equal(items[0].name, "Sara Khan");
  assert.equal(items[0].job_title, "Founder");
  assert.equal(items[0].company, "Smile Clinic");
  assert.equal(items[0].website, "https://smileclinic.ae");
  assert.equal(items[0].size_revenue, "$4M / ~25 staff");
  assert.equal(items[0].location, "Dubai, UAE");
  assert.equal(items[0].linkedin_url, "https://www.linkedin.com/in/sara-khan");
  assert.equal(items[0].signal_type, "Post Ask");
  assert.equal(items[0].signal_age, "12h");
  assert.equal(items[0].signal_summary, "Asked about missed calls");
  assert.equal(items[0].signal_url, "https://linkedin.com/posts/1");
  assert.equal(items[0].warm_up_comment, "Great point on response times.");
  assert.equal(items[0].dm_draft, "Quick A or B?");
  assert.equal(items[0].status, "Warmed");
  assert.equal(items[0].notes, "Follow up Tuesday");

  assert.equal(items[1].row, 4);
  assert.equal(items[1].name, "Omar Ali");
  assert.equal(items[1].status, "New");
});

test("parseLinkedInRows defaults blank/invalid Status to New and preserves all valid statuses", () => {
  const header = ["Name", "LinkedIn URL", "Status"];
  const validStatuses = ["Warmed", "Connected", "Accepted", "DM Sent", "Replied", "Skipped"] as const;
  const rows: string[][] = [
    header,
    ["Blank", "https://linkedin.com/in/blank", ""],
    ["Invalid", "https://linkedin.com/in/invalid", "Cold"],
    ...validStatuses.map((s, i) => [`Lead ${i}`, `https://linkedin.com/in/lead-${i}`, s]),
  ];

  const items = parseLinkedInRows(rows);
  assert.equal(items.length, 2 + validStatuses.length);
  assert.equal(items[0].status, "New");
  assert.equal(items[1].status, "New");
  validStatuses.forEach((s, i) => {
    assert.equal(items[i + 2].status, s);
  });
  assert.deepEqual([...LINKEDIN_STATUSES], ["New", ...validStatuses]);
});

test("dedupeLinkedInInputs skips existing and intra-batch duplicates, drops invalid URLs, and has no cap", () => {
  const existing: LinkedInQueueItem[] = [
    {
      row: 2,
      date_added: "2026-12-30",
      name: "Existing One",
      job_title: "CEO",
      company: "Acme",
      website: "acme.com",
      size_revenue: "$5M",
      location: "London",
      linkedin_url: "https://www.linkedin.com/in/existing-one/?trk=abc",
      signal_type: "Post Ask",
      signal_age: "10h",
      signal_summary: "Asked for CRM",
      signal_url: "https://linkedin.com/posts/10",
      warm_up_comment: "",
      dm_draft: "",
      status: "New",
      notes: "",
    },
  ];

  const incoming: Partial<LinkedInQueueItem>[] = [
    // Matches existing with http:// and no www plus different query params
    { name: "Dup Existing", linkedin_url: "http://linkedin.com/in/existing-one?foo=bar" },
    // Invalid URLs dropped
    { name: "Blank URL", linkedin_url: "" },
    { name: "Bad Host", linkedin_url: "https://twitter.com/in/someone" },
    // First occurrence kept, second duplicate skipped
    { name: "Fresh One", linkedin_url: "https://www.linkedin.com/in/fresh-1/" },
    { name: "Fresh One Dup", linkedin_url: "http://LINKEDIN.COM/in/fresh-1?utm=1" },
  ];

  // Add 35 more unique leads (total 36 unique incoming leads > 30)
  for (let i = 2; i <= 36; i++) {
    incoming.push({
      name: `Lead ${i}`,
      linkedin_url: `https://www.linkedin.com/in/fresh-${i}`,
      status: "New",
    });
  }

  const out = dedupeLinkedInInputs(existing, incoming);
  assert.equal(out.length, 36, "should allow >30 unique rows with no artificial cap");
  assert.equal(out[0].name, "Fresh One");
  assert.equal(out[35].name, "Lead 36");
  assert.match(out[0].date_added, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(out[0].status, "New");
});

test("LINKEDIN_INTENT_PROMPT specifies window, ICP, all 5 signals, off-session tooling, and no cap", () => {
  assert.match(LINKEDIN_INTENT_PROMPT, /24–48 hours/);
  assert.match(LINKEDIN_INTENT_PROMPT, /\$2M–\$10M/);
  assert.match(LINKEDIN_INTENT_PROMPT, /non-enterprise/i);

  for (const signal of ["Post Ask", "Creator Comment", "Active Ad", "Hiring", "Review Pain"]) {
    assert.ok(LINKEDIN_INTENT_PROMPT.includes(signal), `prompt should include signal "${signal}"`);
  }
  assert.deepEqual([...LINKEDIN_SIGNALS], ["Post Ask", "Creator Comment", "Active Ad", "Hiring", "Review Pain"]);

  assert.match(LINKEDIN_INTENT_PROMPT, /100% off-session/i);
  assert.match(LINKEDIN_INTENT_PROMPT, /Treg :free/);
  assert.match(LINKEDIN_INTENT_PROMPT, /Monid/);
  assert.match(LINKEDIN_INTENT_PROMPT, /\$0\.00/);
  assert.match(LINKEDIN_INTENT_PROMPT, /NO cap/);
});

test("LINKEDIN_QUEUE_HEADERS matches the exact 16-column A-P layout", () => {
  assert.equal(LINKEDIN_QUEUE_HEADERS.length, 16);
  assert.deepEqual([...LINKEDIN_QUEUE_HEADERS], [
    "Date added",
    "Name",
    "Job title",
    "Company",
    "Website",
    "Est. size / revenue",
    "Location",
    "LinkedIn URL",
    "Signal type",
    "Signal age",
    "Signal summary",
    "Signal URL",
    "Warm-up comment",
    "DM draft",
    "Status",
    "Notes",
  ]);
});
