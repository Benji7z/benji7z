// GET /api/projects
// Every public, non-fork, non-archived repo of OWNER, except repos tagged
// with the "portfolioignore" topic. Returns name, description, url and the
// language names (largest first) with their GitHub colors. No percentages.

const OWNER = "Benji7z";
const IGNORE_TOPIC = "portfolioignore";
const MAX_REPOS = 40; // each repo costs one extra subrequest (limit: 50 on the free plan)
const FALLBACK_COLOR = "#8b949e";

// GitHub's API does not return language colors, so they are mapped here.
const COLORS = {
  "Assembly": "#6E4C13", "Batchfile": "#C1F12E", "C": "#555555", "C#": "#178600",
  "C++": "#f34b7d", "CMake": "#DA3434", "CSS": "#563d7c", "Dart": "#00B4AB",
  "Dockerfile": "#384d54", "Elixir": "#6e4a7e", "GLSL": "#5686a5", "Go": "#00ADD8",
  "HTML": "#e34c26", "Haskell": "#5e5086", "Java": "#b07219", "JavaScript": "#f1e05a",
  "Jupyter Notebook": "#DA5B0B", "Kotlin": "#A97BFF", "Lua": "#000080", "Makefile": "#427819",
  "Nix": "#7e7eff", "PHP": "#4F5D95", "PowerShell": "#012456", "Python": "#3572A5",
  "Ruby": "#701516", "Rust": "#dea584", "SCSS": "#c6538c", "Shell": "#89e051",
  "Svelte": "#ff3e00", "Swift": "#F05138", "TypeScript": "#3178c6", "Vim Script": "#199f4b",
  "Vue": "#41b883", "Zig": "#ec915c"
};

function json(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extra }
  });
}

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return cached;

  const headers = { Accept: "application/vnd.github+json", "User-Agent": "portfolio" };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  const upstream = await fetch(
    `https://api.github.com/users/${OWNER}/repos?type=owner&sort=pushed&per_page=100`,
    { headers }
  );
  if (!upstream.ok) {
    return json([], 502, { "X-Upstream-Status": String(upstream.status) });
  }

  const repos = (await upstream.json())
    .filter(r => !r.fork && !r.archived && !r.private && !(r.topics || []).includes(IGNORE_TOPIC))
    .slice(0, MAX_REPOS);

  let degraded = false;
  const projects = await Promise.all(repos.map(async r => {
    let names = [];
    try {
      const res = await fetch(r.languages_url, { headers });
      if (res.ok) names = Object.keys(await res.json()); // GitHub lists the largest first
      else degraded = true;
    } catch {
      degraded = true;
    }
    if (!names.length && r.language) names = [r.language];

    return {
      name: r.name,
      desc: r.description,
      url: r.html_url,
      langs: names.map(name => ({ name, color: COLORS[name] || FALLBACK_COLOR }))
    };
  }));

  // If some language lookups failed, only cache briefly so it self-heals.
  const ttl = degraded ? 300 : 3600;
  const response = json(projects, 200, { "Cache-Control": `public, max-age=${ttl}` });
  waitUntil(cache.put(request, response.clone()));
  return response;
}
