import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { deletePreset, updatePreset, type PresetInput } from "@/lib/finder.ts";

export const PATCH = handle(async (req: Request, ctx: IdCtx) => ({
  preset: updatePreset(await idOf(ctx), await body<PresetInput>(req)),
}));
export const DELETE = handle(async (_: Request, ctx: IdCtx) => {
  deletePreset(await idOf(ctx));
  return { ok: true };
});
