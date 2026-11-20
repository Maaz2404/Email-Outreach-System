import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { draftLeads } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ tab: string; keys: string[] }>(req);
  if (!b.tab || !Array.isArray(b.keys) || b.keys.length === 0) throw new Error("Select at least one Lead");
  return draftLeads(await idOf(ctx), b.tab, b.keys.map((key) => ({ key })));
});
