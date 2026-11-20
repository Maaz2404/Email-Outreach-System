import { handle, body } from "@/lib/http.ts";
import { createMailbox, listMailboxes, PRESETS, type MailboxInput } from "@/lib/mailboxes.ts";

export const GET = handle(() => ({ mailboxes: listMailboxes(), presets: PRESETS }));
export const POST = handle(async (req: Request) => ({ id: createMailbox(await body<MailboxInput>(req)) }));
