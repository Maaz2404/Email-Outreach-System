import { handle, body } from "@/lib/http.ts";
import { createFinderRun, listFinderRuns } from "@/lib/finder.ts";

export const GET = handle(() => ({ runs: listFinderRuns() }));
export const POST = handle(async (req: Request) => {
  const b = await body<{ presetId: number; batchSize?: number; budgetMode?: "free" | "subpenny"; extraNotes?: string }>(req);
  return { run: createFinderRun(b) };
});
