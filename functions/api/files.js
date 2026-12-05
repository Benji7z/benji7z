import { hasSession, isSameOrigin, json } from "../_lib/auth.js";

// Leave room for multipart/form-data overhead below Cloudflare's 100 MB
// incoming request-body limit on Free and Pro zones.
const MAX_FILE_SIZE = 64 * 1024 * 1024;

function cleanFilename(name) {
  return Array.from(String(name || "file")).filter(char => {
    const code = char.charCodeAt(0);
    return char !== "/" && char !== String.fromCharCode(92) && code >= 32 && code !== 127;
  }).join("").trim().slice(0, 180) || "file";
}

export async function onRequest({ request, env }) {
  if (!await hasSession(request, env.FILE_HOST_SESSION_SECRET)) {
    return json({ error: "Unauthorized" }, 401, { "Cache-Control": "no-store" });
  }

  if (!env.FILE_STORAGE) return json({ error: "R2 storage is not configured" }, 503);

  try {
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

      let form;
      try {
        form = await request.formData();
      } catch {
        return json({ error: "Invalid upload" }, 400);
      }

      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return json({ error: "No file selected" }, 400);
      if (file.size > MAX_FILE_SIZE) return json({ error: "Files over 64 MiB use multipart upload." }, 413);

      const id = crypto.randomUUID();
      await env.FILE_STORAGE.put(id, file, {
        httpMetadata: { contentType: file.type || "application/octet-stream" },
        customMetadata: { filename: cleanFilename(file.name) }
      });

      return json({
        ok: true,
        file: { id, name: cleanFilename(file.name), size: file.size }
      }, 201, { "Cache-Control": "no-store" });
    }

    return json({ error: "Method not allowed" }, 405, { Allow: "GET, POST" });
  } catch (error) {
    console.error("File storage request failed", error);
    return json({ error: "The file storage request failed. Please try again." }, 500, { "Cache-Control": "no-store" });
  }
}