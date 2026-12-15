import { handle, body } from "@/lib/http.ts";
import { savedLinks, setSavedLinks, type SavedLink } from "@/lib/settings.ts";

export const GET = handle(() => ({ links: savedLinks() }));

export const PUT = handle(async (req: Request) => {
  const b = await body<{ links: SavedLink[] }>(req);
  return { links: setSavedLinks(Array.isArray(b.links) ? b.links : []) };
});
