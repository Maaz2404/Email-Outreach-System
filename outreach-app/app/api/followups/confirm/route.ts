import { handle, body } from "@/lib/http.ts";
import { confirmFollowups } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ ids?: number[] | "all"; day?: string }>(req);
  return { confirmed: confirmFollowups(b.ids ?? "all", new Date(), b.day === "tomorrow" ? "tomorrow" : "today") };
});
