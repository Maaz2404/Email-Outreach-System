import { body, handle } from "@/lib/http.ts";
import { updateLinkedInRow } from "@/lib/linkedinQueue.ts";

type RowCtx = { params: Promise<{ row: string }> };

export const PATCH = handle(async (req: Request, ctx: RowCtx) => {
  const rowId = Number((await ctx.params).row);
  if (!Number.isInteger(rowId) || rowId < 2) throw new Error("Bad row id");

  const b = await body<{
    linkedin_url?: string;
    status?: string;
    notes?: string;
    warm_up_comment?: string;
    dm_draft?: string;
  }>(req);

  const item = await updateLinkedInRow(rowId, String(b.linkedin_url ?? ""), {
    status: b.status,
    notes: b.notes,
    warm_up_comment: b.warm_up_comment,
    dm_draft: b.dm_draft,
  });
  return { item };
});
