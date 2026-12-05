import { createSession, isSameOrigin, json, sessionCookie, verifyPassword } from "../_lib/auth.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST" });
  if (!isSameOrigin(request)) return json({ error: "Invalid origin" }, 403);

  if (!env.FILE_HOST_PASSWORD_HASH || !env.FILE_HOST_SESSION_SECRET) {
    return json({ error: "File hosting is not configured yet" }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  if (!body || typeof body !== "object" || typeof body.password !== "string" || body.password.length > 1024) {
    return json({ error: "Invalid password" }, 400);
  }

  if (!await verifyPassword(body.password, env.FILE_HOST_PASSWORD_HASH)) {
    return json({ error: "Incorrect password" }, 401);
  }

  const token = await createSession(env.FILE_HOST_SESSION_SECRET);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" });
}
