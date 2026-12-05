import { hasSession, isSameOrigin, json } from "../../_lib/auth.js";

function validId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || "");
}

export async function onRequest({ request, env, params }) {
  if (!await hasSession(request, env.FILE_HOST_SESSION_SECRET)) {
    return json({ error: "Unauthorized" }, 401, { "Cache-Control": "no-store" });
  }

  if (!env.FILE_STORAGE) return json({ error: "R2 storage is not configured" }, 503);

  const id = params.id;
  if (!validId(id)) return json({ error: "File not found" }, 404);

  if (request.method === "GET") {
    const object = await env.FILE_STORAGE.get(id);
    if (!object) return json({ error: "File not found" }, 404);

    const filename = object.customMetadata?.filename || "download";
    const safeFallback = filename.replace(/[^a-zA-Z0-9._ -]/g, "_").replaceAll(String.fromCharCode(34), "_").replaceAll(String.fromCharCode(92), "_");
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("Content-Type", object.httpMetadata?.contentType || "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${safeFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    headers.set("Content-Length", String(object.size));
    headers.set("Cache-Control", "private, no-store");
    return new Response(object.body, { headers });
  }

  if (request.method === "DELETE") {
    if (!isSameOrigin(request)) return json({ error: "Invalid origin" }, 403);
    await env.FILE_STORAGE.delete(id);
    return json({ ok: true }, 200, { "Cache-Control": "no-store" });
  }

  return json({ error: "Method not allowed" }, 405, { Allow: "GET, DELETE" });
}
