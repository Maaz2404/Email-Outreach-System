import { handle, body } from "@/lib/http.ts";
import { confirmFollowups } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ ids?: number[] | "all" }>(req);
  return { confirmed: confirmFollowups(b.ids ?? "all") };
});
