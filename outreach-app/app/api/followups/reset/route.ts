import { handle, body } from "@/lib/http.ts";
import { resetLineupOrder } from "@/lib/followups.ts";

export const POST = handle(async (req: Request) => {
  const { mailboxId } = await body<{ mailboxId: number }>(req);
  if (!Number.isInteger(mailboxId)) throw new Error("mailboxId is required");
  return resetLineupOrder(mailboxId);
});
