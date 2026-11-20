import { handle } from "@/lib/http.ts";
import { stats } from "@/lib/stats.ts";

export const GET = handle(() => stats());
