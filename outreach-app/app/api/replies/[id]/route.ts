import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { setReplyCategory } from "@/lib/replies.ts";
import { run } from "@/lib/db.ts";

export const PATCH = handle(async (req: Request, ctx: IdCtx) => {
  const id = await idOf(ctx);
  const b = await body<{ category?: string | null; reviewed?: boolean }>(req);
  if (b.category !== undefined) setReplyCategory(id, b.category || null);
  if (b.reviewed !== undefined) run("UPDATE replies SET reviewed = ? WHERE id = ?", b.reviewed ? 1 : 0, id);
});
