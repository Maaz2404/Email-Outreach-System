import { body, handle } from "@/lib/http.ts";
import {
  LINKEDIN_QUEUE_TAB,
  appendLinkedInRows,
  ensureLinkedInTab,
  listLinkedInQueue,
  type LinkedInQueueItem,
} from "@/lib/linkedinQueue.ts";

export const GET = handle(async (req: Request) => {
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  return listLinkedInQueue({ force });
});

export const POST = handle(async (req: Request) => {
  const b = await body<{ rows?: Partial<LinkedInQueueItem>[]; init?: boolean }>(req);
  if (b.init && !Array.isArray(b.rows)) {
    await ensureLinkedInTab();
    return { ok: true, tab: LINKEDIN_QUEUE_TAB };
  }
  if (!Array.isArray(b.rows)) {
    throw new Error("rows array or init: true is required");
  }
  return appendLinkedInRows(b.rows);
});
