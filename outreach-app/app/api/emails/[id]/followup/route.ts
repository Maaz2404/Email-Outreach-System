import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { manualFollowup } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ body: string; subject?: string }>(req);
  return { id: manualFollowup(await idOf(ctx), b.body ?? "", b.subject) };
});
