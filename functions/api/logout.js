import { clearSessionCookie, isSameOrigin, json } from "../_lib/auth.js";

export async function onRequest({ request }) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST" });
  if (!isSameOrigin(request)) return json({ error: "Invalid origin" }, 403);

  return json({ ok: true }, 200, {
    "Set-Cookie": clearSessionCookie(),
    "Cache-Control": "no-store"
  });
}
