import { json } from "../../_lib/auth.js";
import {
  guard, cleanFilename, cleanContentType, NO_STORE, PART_SIZE, MAX_FILE_BYTES
} from "../../_lib/upload.js";

export async function onRequest(context) {
  const denied = await guard(context, "POST");
  if (denied) return denied;
  const { request, env } = context;

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Invalid request" }, 400);

  const size = body.size;
  if (!Number.isSafeInteger(size) || size < 1) return json({ error: "Invalid file size" }, 400);
  if (size > MAX_FILE_BYTES) return json({ error: "Files must be 10 GB or smaller" }, 413);

  const key = crypto.randomUUID(); // server-chosen; the client never picks object keys
  try {
    const upload = await env.FILE_STORAGE.createMultipartUpload(key, {
      httpMetadata: { contentType: cleanContentType(body.type) },
      customMetadata: { filename: cleanFilename(body.name) }
    });
    return json({
      key: upload.key,
      uploadId: upload.uploadId,
      partSize: PART_SIZE,
      partCount: Math.ceil(size / PART_SIZE)
    }, 201, NO_STORE);
  } catch (error) {
    console.error("multipart create failed:", error);
    return json({ error: "Could not start the upload" }, 502);
  }
}
