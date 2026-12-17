import { handle, body } from "@/lib/http.ts";
import { backfillFollowupLocations, confirmFollowups, type SendWhen } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ ids?: number[] | "all"; day?: string; date?: string; from?: string; to?: string; fallbackTz?: string }>(req);
  // A malformed body must never fall back to 'all' and confirm every waiting Follow-up.
  if (b.ids !== "all" && !Array.isArray(b.ids)) throw new Error('Pass the Follow-ups to confirm as ids, or "all".');
  let when: SendWhen;
  if (b.day === "auto_tz") {
    await backfillFollowupLocations(b.ids);
    when = { autoTz: true, fallbackTz: b.fallbackTz };
  } else if (b.day === "custom") {
    when = { date: b.date ?? "", from: b.from ?? "", to: b.to ?? "" };
  } else if (b.day === "tomorrow") {
    when = "tomorrow";
  } else {
    when = "today";
  }
  return { confirmed: confirmFollowups(b.ids, new Date(), when) };
});
