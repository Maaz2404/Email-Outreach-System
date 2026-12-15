import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { regenerate } from "@/lib/campaigns.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  let b: { instruction?: string; variant?: "A" | "B" } = {};
  try { b = await body(req); } catch { /* empty body is fine */ }
  regenerate(await idOf(ctx), b.instruction, b.variant);
});
