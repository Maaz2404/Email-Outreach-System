import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { schedule } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ start: string; end: string; force?: boolean; includeScheduled?: boolean }>(req);
  return schedule(await idOf(ctx), b.start, b.end, Boolean(b.force), Boolean(b.includeScheduled));
});
