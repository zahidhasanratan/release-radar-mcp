import semver from "semver";
import type { GithubRelease } from "./types.js";
import { getCached, setCached } from "./cache.js";

const API = "https://api.github.com";

function authHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN;
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "release-radar-mcp/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    h.Authorization = `Bearer ${token}`;
  }
  return h;
}

export async function listReleases(owner: string, repo: string, perPage = 30): Promise<GithubRelease[]> {
  const key = `rel:${owner}/${repo}:${perPage}`;
  const hit = getCached<GithubRelease[]>("github", key);
  if (hit) return hit;

  const url = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=${perPage}`;
  const res = await fetch(url, { headers: authHeaders() });
  if (res.status === 404) {
    throw new Error(`GitHub: repository not found ${owner}/${repo}`);
  }
  if (res.status === 403) {
    const reset = res.headers.get("x-ratelimit-reset");
    throw new Error(
      `GitHub: ${res.status} — rate limit or forbidden. Set GITHUB_TOKEN for higher limits. Retry after: ${reset ?? "unknown"}`
    );
  }
  if (!res.ok) {
    throw new Error(`GitHub: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as GithubRelease[];
  setCached("github", key, data);
  return data;
}

export function filterReleasesSince(
  releases: GithubRelease[],
  sinceIso: string,
  sinceVersion?: string
): GithubRelease[] {
  const sinceDate = new Date(sinceIso).getTime();
  const out: GithubRelease[] = [];
  for (const r of releases) {
    if (!r.published_at) continue;
    const t = new Date(r.published_at).getTime();
    if (t < sinceDate) continue;
    if (sinceVersion) {
      const tag = (r.tag_name || "").replace(/^v/i, "");
      const cmp = compareTagToVersion(tag, sinceVersion);
      if (cmp <= 0) continue;
    }
    out.push(r);
  }
  return out.sort((a, b) => new Date(a.published_at!).getTime() - new Date(b.published_at!).getTime());
}

/** Best-effort: return 1 if tag is newer than sinceVersion, 0 if equal, -1 if older */
function compareTagToVersion(tag: string, sinceVersion: string): number {
  const coerced = semver.coerce(tag);
  const base = semver.coerce(sinceVersion);
  if (!coerced || !base) return tag.localeCompare(sinceVersion);
  if (semver.gt(coerced, base)) return 1;
  if (semver.lt(coerced, base)) return -1;
  return 0;
}
