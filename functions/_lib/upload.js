import { hasSession, isSameOrigin, json } from "./auth.js";

export const PART_SIZE = 16 * 1024 * 1024;        // R2: every part except the last must be the same size, >= 5 MiB
export const MAX_PARTS = 640;                      // 640 x 16 MiB = 10 GiB max file (R2 itself allows 10,000 parts)
export const MAX_FILE_BYTES = PART_SIZE * MAX_PARTS;
export const SINGLE_UPLOAD_MAX = 32 * 1024 * 1024; // limit for the one-request upload

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UPLOAD_ID_RE = /^[\x21-\x7E]{1,1024}$/;
const CONTENT_TYPE_RE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i;

export const NO_STORE = { "Cache-Control": "no-store" };

export function cleanFilename(name) {
  return Array.from(String(name || "file")).filter(char => {
    const code = char.charCodeAt(0);
    return char !== "/" && char !== String.fromCharCode(92) && code >= 32 && code !== 127;
  }).join("").trim().slice(0, 180) || "file";
}

export function cleanContentType(type) {
  return typeof type === "string" && CONTENT_TYPE_RE.test(type)
    ? type.toLowerCase()
    : "application/octet-stream";
}

export const isValidKey = value => typeof value === "string" && UUID_RE.test(value);
export const isValidUploadId = value => typeof value === "string" && UPLOAD_ID_RE.test(value);

// Returns a Response if the request must be rejected, otherwise null.
export async function guard({ request, env }, method) {
  if (request.method !== method) return json({ error: "Method not allowed" }, 405, { Allow: method });
  if (!isSameOrigin(request)) return json({ error: "Invalid origin" }, 403);
  if (!await hasSession(request, env.FILE_HOST_SESSION_SECRET)) {
    return json({ error: "Unauthorized" }, 401, NO_STORE);
  }
  if (!env.FILE_STORAGE) return json({ error: "R2 storage is not configured" }, 503);
  return null;
}
