import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { deleteFinderRun, updateFinderRun } from "@/lib/finder.ts";

export const PATCH = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ status?: "queued" | "running" | "done" | "cancelled"; summary?: string; hot_count?: number; warm_count?: number; spend_usd?: number }>(req);
  return { run: updateFinderRun(await idOf(ctx), b) };
});
export const DELETE = handle(async (_: Request, ctx: IdCtx) => {
  deleteFinderRun(await idOf(ctx));
  return { ok: true };
});
