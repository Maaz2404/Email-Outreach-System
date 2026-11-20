import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { reassignFromMailbox } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const { mailboxId } = await body<{ mailboxId: number }>(req);
  return { moved: reassignFromMailbox(await idOf(ctx), Number(mailboxId)) };
});
