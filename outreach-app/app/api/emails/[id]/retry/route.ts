import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { retryFailed } from "@/lib/campaigns.ts";

export const POST = handle(async (_: Request, ctx: IdCtx) => retryFailed(await idOf(ctx)));
