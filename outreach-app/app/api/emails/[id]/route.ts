import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { discardEmail, updateEmail } from "@/lib/campaigns.ts";

export const PATCH = handle(async (req: Request, ctx: IdCtx) => updateEmail(await idOf(ctx), await body(req)));
export const DELETE = handle(async (_: Request, ctx: IdCtx) => discardEmail(await idOf(ctx)));
