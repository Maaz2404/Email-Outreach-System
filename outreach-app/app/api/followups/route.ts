import { handle, body } from "@/lib/http.ts";
import { followupReview, lineup } from "@/lib/followups.ts";
import { followupSettings, updateFollowupSettings, type FollowupSettings } from "@/lib/settings.ts";

export const GET = handle(async () => ({ settings: followupSettings(), ...(await lineup()), review: followupReview() }));
export const PATCH = handle(async (req: Request) => updateFollowupSettings(await body<Partial<FollowupSettings>>(req)));
