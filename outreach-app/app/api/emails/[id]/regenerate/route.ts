import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { regenerate } from "@/lib/campaigns.ts";

export const POST = handle(async (_: Request, ctx: IdCtx) => regenerate(await idOf(ctx)));
