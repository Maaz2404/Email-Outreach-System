import { handle, body } from "@/lib/http.ts";
import { confirmFollowups, type SendWhen } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ ids?: number[] | "all"; day?: string; date?: string; from?: string; to?: string }>(req);
  const when: SendWhen = b.day === "custom" ? { date: b.date ?? "", from: b.from ?? "", to: b.to ?? "" } : b.day === "tomorrow" ? "tomorrow" : "today";
  return { confirmed: confirmFollowups(b.ids ?? "all", new Date(), when) };
});
