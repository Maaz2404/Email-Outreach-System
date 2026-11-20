import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { campaignDetail, setCampaignMailboxes, updateCampaign } from "@/lib/campaigns.ts";

export const GET = handle(async (_: Request, ctx: IdCtx) => campaignDetail(await idOf(ctx)));

export const PATCH = handle(async (req: Request, ctx: IdCtx) => {
  const id = await idOf(ctx);
  const b = await body(req);
  updateCampaign(id, b);
  if (Array.isArray(b.mailboxIds)) setCampaignMailboxes(id, b.mailboxIds.map(Number));
  return campaignDetail(id);
});
