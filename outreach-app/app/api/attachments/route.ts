import { handle } from "@/lib/http.ts";
import { listAttachments, saveAttachment } from "@/lib/attachments.ts";

export const GET = handle(() => ({ attachments: listAttachments() }));

export const POST = handle(async (req: Request) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new Error("Choose a file to upload");
  const name = typeof form.get("name") === "string" ? String(form.get("name")) : undefined;
  const buf = Buffer.from(await file.arrayBuffer());
  const attachment = saveAttachment({
    name,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    content: buf,
  });
  return { attachment };
});
