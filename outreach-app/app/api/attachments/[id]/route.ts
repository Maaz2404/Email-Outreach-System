import { handle, idOf, type IdCtx } from "@/lib/http.ts";
import { deleteAttachment } from "@/lib/attachments.ts";

export const DELETE = handle(async (_: Request, ctx: IdCtx) => {
  deleteAttachment(await idOf(ctx));
  return { ok: true };
});
