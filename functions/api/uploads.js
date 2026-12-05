import { hasSession, isSameOrigin, json } from "../_lib/auth.js";

// Keep each incoming request comfortably below Cloudflare's 100 MB request-body
// limit on Free and Pro zones. R2 requires every non-final part to be >= 5 MiB.
const SINGLE_UPLOAD_LIMIT = 64 * 1024 * 1024;
const PART_SIZE = 64 * 1024 * 1024;
const MAX_PARTS = 10000;
const MAX_FILE_SIZE = PART_SIZE * MAX_PARTS;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function response(data, status = 200) {
  return json(data, status, { "Cache-Control": "no-store" });
}

function cleanFilename(name) {
  return Array.from(String(name || "file")).filter(char => {
    const code = char.charCodeAt(0);
    return char !== "/" && char !== String.fromCharCode(92) && code >= 32 && code !== 127;
  }).join("").trim().slice(0, 180) || "file";
}

function validUploadId(uploadId) {
  return typeof uploadId === "string" && uploadId.length > 0 && uploadId.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(uploadId);
}

function getUploadParams(url) {
  const id = url.searchParams.get("id");
  const uploadId = url.searchParams.get("uploadId");
  if (!UUID_PATTERN.test(id || "") || !validUploadId(uploadId)) return null;
  return { id, uploadId };
}

async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

function completedFile(object, id) {
  const expectedSize = Number(object?.customMetadata?.expectedSize);
  if (!object || !Number.isSafeInteger(expectedSize) || object.size !== expectedSize) return null;
  return {
    ok: true,
    file: {
      id,
      name: object.customMetadata?.filename || "file",
      size: object.size
    }
  };
}

export async function onRequest({ request, env }) {
  if (!await hasSession(request, env.FILE_HOST_SESSION_SECRET)) {
    return response({ error: "Unauthorized" }, 401);
  }

  if (!env.FILE_STORAGE) return response({ error: "R2 storage is not configured" }, 503);
  if (!isSameOrigin(request)) return response({ error: "Invalid origin" }, 403);

  const url = new URL(request.url);
  const action = url.searchParams.get("action");
  if (!action) return response({ error: "Missing upload action" }, 400);

  try {
    if (action === "create") {
      if (request.method !== "POST") return response({ error: "Method not allowed" }, 405);
      const body = await readJson(request);
      if (!body) return response({ error: "Invalid upload details" }, 400);

      const size = body.size;
      if (!Number.isSafeInteger(size) || size <= SINGLE_UPLOAD_LIMIT) {
        return response({ error: "This file is too small for multipart upload." }, 400);
      }
      if (size > MAX_FILE_SIZE || Math.ceil(size / PART_SIZE) > MAX_PARTS) {
        return response({ error: "File exceeds the multipart upload limit." }, 413);
      }

      const filename = cleanFilename(body.name);
      const contentType = typeof body.type === "string" && body.type.length <= 127 && /^[\w.+-]+\/[\w.+-]+$/.test(body.type)
        ? body.type
        : "application/octet-stream";
      const id = crypto.randomUUID();
      const multipart = await env.FILE_STORAGE.createMultipartUpload(id, {
        httpMetadata: { contentType },
        customMetadata: { filename, expectedSize: String(size) }
      });

      return response({ ok: true, id, uploadId: multipart.uploadId, partSize: PART_SIZE }, 201);
    }

    const uploadParams = getUploadParams(url);
    if (!uploadParams) return response({ error: "Invalid upload identifier" }, 400);
    const { id, uploadId } = uploadParams;

    if (action === "part") {
      if (request.method !== "PUT") return response({ error: "Method not allowed" }, 405);
      if (!request.body) return response({ error: "Missing upload part" }, 400);

      const partText = url.searchParams.get("partNumber") || "";
      if (!/^[1-9]\d*$/.test(partText)) return response({ error: "Invalid part number" }, 400);
      const partNumber = Number(partText);
      if (!Number.isSafeInteger(partNumber) || partNumber > MAX_PARTS) {
        return response({ error: "Part number is out of range" }, 400);
      }

      try {
        const multipart = env.FILE_STORAGE.resumeMultipartUpload(id, uploadId);
        const uploadedPart = await multipart.uploadPart(partNumber, request.body);
        return response({ ok: true, partNumber: uploadedPart.partNumber, etag: uploadedPart.etag });
      } catch (error) {
        console.error("R2 multipart part upload failed", error);
        return response({ error: "Cloudflare R2 could not accept this part. Please retry." }, 502);
      }
    }

    if (action === "complete") {
      if (request.method !== "POST") return response({ error: "Method not allowed" }, 405);
      const body = await readJson(request);
      if (!body || !Array.isArray(body.parts) || body.parts.length < 1 || body.parts.length > MAX_PARTS) {
        return response({ error: "Invalid multipart completion data" }, 400);
      }

      const parts = [];
      for (let index = 0; index < body.parts.length; index++) {
        const part = body.parts[index];
        if (!part || part.partNumber !== index + 1 || typeof part.etag !== "string" || part.etag.length < 1 || part.etag.length > 1024) {
          return response({ error: "Uploaded parts are missing, duplicated, or out of order" }, 400);
        }
        parts.push({ partNumber: part.partNumber, etag: part.etag });
      }

      try {
        const multipart = env.FILE_STORAGE.resumeMultipartUpload(id, uploadId);
        const object = await multipart.complete(parts);
        const file = completedFile(object, id);
        if (!file) {
          await env.FILE_STORAGE.delete(id);
          return response({ error: "The completed file size did not match the original upload." }, 422);
        }
        return response(file, 201);
      } catch (error) {
        // Completion can succeed even if its response is lost. Treat a matching
        // completed object as success so a client retry does not report failure.
        try {
          const existing = await env.FILE_STORAGE.head(id);
          const file = completedFile(existing, id);
          if (file) return response(file, 200);
        } catch (headError) {
          console.error("Could not verify multipart completion", headError);
        }
        console.error("R2 multipart completion failed", error);
        return response({ error: "Could not finish the upload. Please retry or start again." }, 502);
      }
    }

    if (action === "abort") {
      if (request.method !== "DELETE") return response({ error: "Method not allowed" }, 405);
      try {
        await env.FILE_STORAGE.resumeMultipartUpload(id, uploadId).abort();
      } catch (error) {
        // An already-completed or expired upload has nothing left to abort.
        try {
          const existing = await env.FILE_STORAGE.head(id);
          const file = completedFile(existing, id);
          if (file) return response({ ok: true, alreadyCompleted: true, file: file.file });
        } catch (headError) {
          console.error("Could not inspect upload during abort", headError);
        }
        console.error("R2 multipart abort failed", error);
        return response({ error: "Could not clean up the unfinished upload." }, 502);
      }
      return response({ ok: true });
    }

    return response({ error: "Unknown upload action" }, 400);
  } catch (error) {
    console.error("Multipart upload request failed", error);
    return response({ error: "The upload request failed. Please try again." }, 500);
  }
}