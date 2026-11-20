import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { unconfirm } from "@/lib/campaigns.ts";

export const POST = handle(async (_: Request, ctx: IdCtx) => unconfirm(await idOf(ctx)));
