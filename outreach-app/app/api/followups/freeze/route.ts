// Freeze or unfreeze selected Line-up entries or To-review follow-up drafts until a date (YYYY-MM-DD, PKT).
import { handle, body } from "@/lib/http.ts";
import { freezeFollowups, freezeLineup, unfreezeFollowups, unfreezeLineup } from "@/lib/followups.ts";

interface FreezeReq {
  action: "freeze" | "unfreeze";
  target: "lineup" | "review";
  ids: number[];
  until?: string;
}

export const POST = handle(async (req: Request) => {
  const { action, target, ids, until } = await body<FreezeReq>(req);
  if (!Array.isArray(ids) || ids.length === 0) throw new Error("Select at least one follow-up");
  if (action === "freeze") {
    if (!until) throw new Error("Pick a date when frozen follow-ups should reappear");
    const count = target === "lineup" ? freezeLineup(ids, until) : target === "review" ? freezeFollowups(ids, until) : (() => { throw new Error("Unknown target"); })();
    return { count, until };
  }
  if (action === "unfreeze") {
    const count = target === "lineup" ? unfreezeLineup(ids) : target === "review" ? unfreezeFollowups(ids) : (() => { throw new Error("Unknown target"); })();
    return { count };
  }
  throw new Error("Unknown action");
});
