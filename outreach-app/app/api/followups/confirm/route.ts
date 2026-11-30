import { handle, body } from "@/lib/http.ts";
import { confirmFollowups, type SendWhen } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ ids?: number[] | "all"; day?: string; date?: string; from?: string; to?: string }>(req);
  // A malformed body must never fall back to 'all' and confirm every waiting Follow-up.
  if (b.ids !== "all" && !Array.isArray(b.ids)) throw new Error('Pass the Follow-ups to confirm as ids, or "all".');
  const when: SendWhen = b.day === "custom" ? { date: b.date ?? "", from: b.from ?? "", to: b.to ?? "" } : b.day === "tomorrow" ? "tomorrow" : "today";
  return { confirmed: confirmFollowups(b.ids, new Date(), when) };
});
