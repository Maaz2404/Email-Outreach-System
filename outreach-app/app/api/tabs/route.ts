import { handle, body } from "@/lib/http.ts";
import { createLeadList, listLeadTabs } from "@/lib/sheets.ts";

export const GET = handle(async () => ({ tabs: await listLeadTabs() }));

export const POST = handle(async (req: Request) => {
  const { title } = await body<{ title?: string }>(req);
  if (!title?.trim()) throw new Error("Title is required");
  await createLeadList(title.trim());
  return { ok: true };
});
