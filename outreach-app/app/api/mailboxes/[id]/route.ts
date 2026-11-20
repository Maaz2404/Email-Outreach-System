import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { deleteMailbox, updateMailbox, type MailboxInput } from "@/lib/mailboxes.ts";

export const PATCH = handle(async (req: Request, ctx: IdCtx) => updateMailbox(await idOf(ctx), await body<MailboxInput>(req)));
export const DELETE = handle(async (_: Request, ctx: IdCtx) => deleteMailbox(await idOf(ctx)));
