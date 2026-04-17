import type { NpmPackageDoc } from "./types.js";
import { getCached, setCached } from "./cache.js";

const REGISTRY = "https://registry.npmjs.org";

export async function fetchNpmPackage(name: string): Promise<NpmPackageDoc> {
  const key = `pkg:${name}`;
  const hit = getCached<NpmPackageDoc>("npm", key);
  if (hit) return hit;

  const url = `${REGISTRY}/${encodeURIComponent(name).replace(/%40/g, "@")}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "release-radar-mcp/1.0 (https://mcpize.com)",
    },
  });
  if (!res.ok) {
    throw new Error(`npm registry: ${res.status} ${res.statusText} for ${name}`);
  }
  const data = (await res.json()) as NpmPackageDoc;
  setCached("npm", key, data);
  return data;
}

export function getRepoFromPackage(doc: NpmPackageDoc, version: string): { owner: string; repo: string } | null {
  const v = doc.versions?.[version];
  let parsed = parseGithubRepo(v?.repository ?? doc.repository);
  if (parsed) return parsed;
  const latest = doc["dist-tags"]?.latest;
  if (latest && doc.versions?.[latest]) {
    parsed = parseGithubRepo(doc.versions[latest].repository ?? doc.repository);
  }
  return parsed;
}

/** Parse npm `repository` field into owner/repo */
export function parseGithubRepo(repository: unknown): { owner: string; repo: string } | null {
  if (!repository) return null;
  if (typeof repository === "string") {
    const m = repository.match(/github\.com[:/]([^/]+)\/([^/.]+)/i);
    if (m) return { owner: m[1], repo: m[2].replace(/\.git$/i, "") };
    return null;
  }
  if (typeof repository === "object" && repository !== null && "url" in repository) {
    const url = (repository as { url?: string }).url;
    if (typeof url === "string") {
      return parseGithubRepo(url);
    }
  }
  return null;
}
