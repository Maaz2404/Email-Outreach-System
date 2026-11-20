import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { confirm } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ ids?: number[] }>(req);
  return { confirmed: confirm(await idOf(ctx), Array.isArray(b.ids) ? b.ids.map(Number) : "all") };
});
