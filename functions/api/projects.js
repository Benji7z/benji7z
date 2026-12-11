export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  const headers = new Headers({
    "Accept": "application/vnd.github+json",
    "User-Agent": "portfolio"
  });

  if (env.GITHUB_TOKEN) {
    headers.set("Authorization", `Bearer ${env.GITHUB_TOKEN}`);
  }

  const upstream = await fetch(
    "https://api.github.com/search/repositories?q=user:Benji7z+topic:portfolio&sort=updated",
    { headers }
  );

  if (!upstream.ok) {
    return new Response("[]", {
      status: 502,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Upstream-Status": String(upstream.status)
      }
    });
  }

  const data = await upstream.json();
  const projects = (data.items || [])
    .filter(repo => !repo.fork && !repo.archived)
    .map(repo => ({
      name: repo.name,
      desc: repo.description,
      url: repo.html_url,
      tags: [...new Set([repo.language, ...(repo.topics || [])]
        .filter(tag => tag && tag !== "portfolio"))]
    }));

  const response = new Response(JSON.stringify(projects), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600"
    }
  });

  waitUntil(cache.put(request, response.clone()));
  return response;
}
