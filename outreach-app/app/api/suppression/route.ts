import { handle, body } from "@/lib/http.ts";
import { addSuppression, listSuppression, removeSuppression } from "@/lib/suppression.ts";

export const GET = handle(() => ({ items: listSuppression() }));
export const POST = handle(async (req: Request) => {
  const b = await body<{ value: string; reason?: string }>(req);
  addSuppression(b.value ?? "", b.reason || "manual");
});
export const DELETE = handle(async (req: Request) => removeSuppression(Number(new URL(req.url).searchParams.get("id"))));
