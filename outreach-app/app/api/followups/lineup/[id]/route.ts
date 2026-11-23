// Line-up actions on one first email: move up/down, remove from follow-up, restore.
import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { moveInLineup, removeFromFollowup, restoreToFollowup } from "@/lib/followups.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const id = await idOf(ctx);
  const { action } = await body<{ action: string }>(req);
  if (action === "up" || action === "down") return moveInLineup(id, action);
  if (action === "remove") return removeFromFollowup(id);
  if (action === "restore") return restoreToFollowup(id);
  throw new Error("Unknown action");
});
