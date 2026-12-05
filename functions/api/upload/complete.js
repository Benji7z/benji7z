import { json } from "../../_lib/auth.js";
import { guard, isValidKey, isValidUploadId, NO_STORE, MAX_PARTS } from "../../_lib/upload.js";

export async function onRequest(context) {
  const denied = await guard(context, "POST");
  if (denied) return denied;
  const { request, env } = context;

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request" }, 400); }
  if (!body || !isValidKey(body.key) || !isValidUploadId(body.uploadId)) {
    return json({ error: "Invalid upload" }, 400);
  }

  const { parts } = body;
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) {
    return json({ error: "Invalid part list" }, 400);
  }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    // must be exactly 1..N in order, so a missing chunk can never be "completed"
    if (!part || part.partNumber !== i + 1 || typeof part.etag !== "string" ||
        part.etag.length < 1 || part.etag.length > 256) {
      return json({ error: "Invalid part list" }, 400);
    }
  }

  try {
    const upload = env.FILE_STORAGE.resumeMultipartUpload(body.key, body.uploadId);
    const object = await upload.complete(parts.map(p => ({ partNumber: p.partNumber, etag: p.etag })));
    return json({
      ok: true,
      file: { id: object.key, name: object.customMetadata?.filename || object.key, size: object.size }
    }, 200, NO_STORE);
  } catch (error) {
    console.error("multipart complete failed:", error);
    return json({ error: "Could not finish the upload. A part may be missing or the upload expired." }, 400);
  }
}
