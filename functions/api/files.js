import { hasSession, isSameOrigin, json } from "../_lib/auth.js";
import { cleanFilename, SINGLE_UPLOAD_MAX } from "../_lib/upload.js";

export async function onRequest({ request, env }) {
  if (!await hasSession(request, env.FILE_HOST_SESSION_SECRET)) {
    return json({ error: "Unauthorized" }, 401, { "Cache-Control": "no-store" });
  }

  if (!env.FILE_STORAGE) return json({ error: "R2 storage is not configured" }, 503);

  if (request.method === "GET") {
    const files = [];
    let cursor;

    do {
      const page = await env.FILE_STORAGE.list({ limit: 1000, cursor });
      for (const object of page.objects) {
        files.push({
          id: object.key,
          name: object.customMetadata?.filename || object.key,
          size: object.size,
          uploaded: object.uploaded?.toISOString?.() || null
        });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);

    files.sort((a, b) => (b.uploaded || "").localeCompare(a.uploaded || ""));
    return json({ files }, 200, { "Cache-Control": "no-store" });
  }

  if (request.method === "POST") {
    if (!isSameOrigin(request)) return json({ error: "Invalid origin" }, 403);

    const declared = Number(request.headers.get("Content-Length"));
    if (Number.isFinite(declared) && declared > SINGLE_UPLOAD_MAX + 1024 * 1024) {
      return json({ error: "Use chunked upload for files over 32 MB" }, 413);
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return json({ error: "Invalid upload" }, 400);
    }

    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function") return json({ error: "No file selected" }, 400);
    if (file.size > SINGLE_UPLOAD_MAX) return json({ error: "Single uploads must be 32 MB or smaller" }, 413);

    const id = crypto.randomUUID();
    await env.FILE_STORAGE.put(id, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type || "application/octet-stream" },
      customMetadata: { filename: cleanFilename(file.name) }
    });

    return json({
      ok: true,
      file: { id, name: cleanFilename(file.name), size: file.size }
    }, 201, { "Cache-Control": "no-store" });
  }

  return json({ error: "Method not allowed" }, 405, { Allow: "GET, POST" });
}
