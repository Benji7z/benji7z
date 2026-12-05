import { json } from "../../_lib/auth.js";
import { guard, isValidKey, isValidUploadId, NO_STORE } from "../../_lib/upload.js";

export async function onRequest(context) {
  const denied = await guard(context, "POST");
  if (denied) return denied;
  const { request, env } = context;

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request" }, 400); }
  if (!body || !isValidKey(body.key) || !isValidUploadId(body.uploadId)) {
    return json({ error: "Invalid upload" }, 400);
  }

  try {
    await env.FILE_STORAGE.resumeMultipartUpload(body.key, body.uploadId).abort();
  } catch (error) {
    console.error("multipart abort failed:", error); // already aborted/expired: fine
  }
  return json({ ok: true }, 200, NO_STORE);
}
