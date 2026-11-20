import { handle } from "@/lib/http.ts";
import { listReplies } from "@/lib/replies.ts";

export const GET = handle((req: Request) => {
  const f = new URL(req.url).searchParams.get("filter");
  return { replies: listReplies(f === "flagged" || f === "unreviewed" ? f : "all") };
});
