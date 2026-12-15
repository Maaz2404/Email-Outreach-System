import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { attachToCampaign, detachFromCampaign, listCampaignAttachments } from "@/lib/attachments.ts";

export const GET = handle(async (_: Request, ctx: IdCtx) => ({
  attachments: listCampaignAttachments(await idOf(ctx)),
}));

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const cid = await idOf(ctx);
  const b = await body<{ attachmentId: number; includeInFollowups?: boolean }>(req);
  attachToCampaign(cid, Number(b.attachmentId), Boolean(b.includeInFollowups));
  return { attachments: listCampaignAttachments(cid) };
});

export const DELETE = handle(async (req: Request, ctx: IdCtx) => {
  const cid = await idOf(ctx);
  const b = await body<{ attachmentId: number }>(req);
  detachFromCampaign(cid, Number(b.attachmentId));
  return { attachments: listCampaignAttachments(cid) };
});
