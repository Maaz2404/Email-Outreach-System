import { handle, body } from "@/lib/http.ts";
import { prepareFollowups } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const b = await body<{ mailboxId?: number }>(req);
  return { created: await prepareFollowups(new Date(), b.mailboxId) };
});
