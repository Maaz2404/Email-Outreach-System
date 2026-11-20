import { handle, body } from "@/lib/http.ts";
import { createCampaign, listCampaigns } from "@/lib/campaigns.ts";

export const GET = handle(() => ({ campaigns: listCampaigns() }));
export const POST = handle(async (req: Request) => ({ id: createCampaign(String((await body(req)).name ?? "")) }));
