import { handle, body, idOf, type IdCtx } from "@/lib/http.ts";
import { sendTestEmail } from "@/lib/sender.ts";

export const POST = handle(async (req: Request, ctx: IdCtx) => {
  const b = await body<{ to: string; mailboxId?: number; subject?: string; body?: string }>(req);
  return sendTestEmail(await idOf(ctx), b.to, { mailboxId: b.mailboxId, subject: b.subject, body: b.body });
});
