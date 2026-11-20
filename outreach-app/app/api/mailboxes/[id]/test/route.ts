import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { testAndRecover } from "@/lib/mailboxes.ts";

export const POST = handle(async (_: Request, ctx: IdCtx) => testAndRecover(await idOf(ctx)));
