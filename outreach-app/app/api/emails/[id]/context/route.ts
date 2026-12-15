import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { getEmailLeadContext } from "@/lib/campaigns.ts";

export const GET = handle(async (_: Request, ctx: IdCtx) => getEmailLeadContext(await idOf(ctx)));
