import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { setState } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const { action } = await body<{ action: "pause" | "resume" | "archive" }>(req);
  setState(await idOf(ctx), action);
});
