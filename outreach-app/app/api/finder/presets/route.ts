import { handle, body } from "@/lib/http.ts";
import { createPreset, listPresets, type PresetInput } from "@/lib/finder.ts";

export const GET = handle(() => ({ presets: listPresets() }));
export const POST = handle(async (req: Request) => ({ preset: createPreset(await body<PresetInput>(req)) }));
