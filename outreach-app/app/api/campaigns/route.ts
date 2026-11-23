import { handle, body } from "@/lib/http.ts";
import { createCampaign, listCampaigns } from "@/lib/campaigns.ts";

export const GET = handle(() => ({ campaigns: listCampaigns() }));
export const POST = handle(async (req: Request) => {
  const b = await body(req);
  return { id: createCampaign(String(b.name ?? ""), b.copyFrom == null || b.copyFrom === "" ? undefined : Number(b.copyFrom)) };
});
