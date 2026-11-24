import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { discardAllDrafts } from "@/lib/campaigns.ts";

/** DELETE: discard every Draft of the Campaign. */
export const DELETE = handle(async (_: Request, ctx: IdCtx) => ({ discarded: discardAllDrafts(await idOf(ctx)) }));
