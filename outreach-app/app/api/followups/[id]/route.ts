// One Follow-up: regenerate or unconfirm. Edit and discard use /api/emails/[id].
import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { regenerateFollowup, unconfirmFollowup } from "@/lib/followups.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const id = await idOf(ctx);
  const { action } = await body<{ action: string }>(req);
  if (action === "regenerate") return regenerateFollowup(id);
  if (action === "unconfirm") return unconfirmFollowup(id);
  throw new Error("Unknown action");
});
