import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { backfillLeadLocations, schedule } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const cid = await idOf(ctx);
  const b = await body<{ start: string; end: string; force?: boolean; includeScheduled?: boolean; businessHours?: boolean; fallbackTz?: string }>(req);
  if (b.businessHours) await backfillLeadLocations(cid);
  return schedule(cid, b.start, b.end, Boolean(b.force), Boolean(b.includeScheduled), {
    businessHours: Boolean(b.businessHours),
    fallbackTz: b.fallbackTz,
  });
});
