import { json } from "../../_lib/auth.js";
import {
  guard, isValidKey, isValidUploadId, NO_STORE, PART_SIZE, MAX_PARTS
} from "../../_lib/upload.js";

export async function onRequest(context) {
  const denied = await guard(context, "PUT");
  if (denied) return denied;
  const { request, env } = context;

  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  const uploadId = url.searchParams.get("uploadId");
  const partNumber = Number(url.searchParams.get("part"));

  if (!isValidKey(key) || !isValidUploadId(uploadId)) return json({ error: "Invalid upload" }, 400);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_PARTS) {
    return json({ error: "Invalid part number" }, 400);
  }

  const length = Number(request.headers.get("Content-Length"));
  if (!Number.isInteger(length) || length < 1) return json({ error: "Content-Length required" }, 411);
  if (length > PART_SIZE) return json({ error: "Part too large" }, 413);
  if (!request.body) return json({ error: "Empty part" }, 400);

  try {
    const upload = env.FILE_STORAGE.resumeMultipartUpload(key, uploadId);
    const part = await upload.uploadPart(partNumber, request.body);
    return json({ partNumber: part.partNumber, etag: part.etag }, 200, NO_STORE);
  } catch (error) {
    console.error("multipart part failed:", error);
    return json({ error: "Could not store this part. The upload may have expired." }, 502);
  }
}
