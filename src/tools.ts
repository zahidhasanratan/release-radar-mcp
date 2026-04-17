/**
 * Release Radar — pure tool functions for MCP registration.
 */
import semver from "semver";
import { cwd as processCwd } from "node:process";
import { readLockfileContent, parseLockfile } from "./lib/lockfile.js";
import type { ParsedLockfile } from "./lib/types.js";
import { fetchNpmPackage, getRepoFromPackage } from "./lib/npm-client.js";
import { filterReleasesSince, listReleases } from "./lib/github-client.js";
import { summarizeReleaseImpact } from "./lib/digest.js";
import type { NpmPackageDoc } from "./lib/types.js";

const MAX_DIGEST_PACKAGES = 40;

function resolvePinnedVersion(doc: NpmPackageDoc, rangeOrVersion: string): string | null {
  const versions = Object.keys(doc.versions || {}).filter((v) => semver.valid(v));
  if (doc.versions?.[rangeOrVersion]) return rangeOrVersion;
  const satisfied = semver.maxSatisfying(versions, rangeOrVersion, true);
  if (satisfied) return satisfied;
  return doc["dist-tags"]?.latest || null;
}

export interface ParseLockfileResult {
  [key: string]: unknown;
  format: ParsedLockfile["format"];
  packages: Record<string, string>;
  direct: string[];
  package_count: number;
  warnings: string[];
}

export function parseLockfileOp(input: {
  lockfile_path?: string;
  lockfile_content?: string;
  ecosystem?: string;
}): ParseLockfileResult {
  if (input.ecosystem && input.ecosystem !== "npm") {
    throw new Error('Only ecosystem "npm" is supported in MVP');
  }
  const cwd = processCwd();
  const content = readLockfileContent(input.lockfile_path, input.lockfile_content, cwd);
  const hint = input.lockfile_path ?? "";
  const parsed = parseLockfile(content, hint);
  return {
    format: parsed.format,
    packages: parsed.packages,
    direct: parsed.direct,
    package_count: Object.keys(parsed.packages).length,
    warnings: parsed.warnings,
  };
}

export interface FetchPackageMetadataResult {
  [key: string]: unknown;
  name: string;
  version_requested?: string;
  version_resolved: string;
  description?: string;
  dist_tags: Record<string, string>;
  time_published?: string;
  repository?: { owner: string; repo: string } | null;
  homepage?: string;
  fetched_at: string;
}

export async function fetchPackageMetadataOp(input: {
  package_name: string;
  version?: string;
}): Promise<FetchPackageMetadataResult> {
  const doc = await fetchNpmPackage(input.package_name);
  const distTags = doc["dist-tags"] || {};
  const resolved = input.version || distTags.latest || Object.keys(doc.versions || {})[0];
  if (!resolved) {
    throw new Error(`No version resolved for ${input.package_name}`);
  }
  const t = doc.time?.[resolved];
  const repo = getRepoFromPackage(doc, resolved);
  return {
    name: doc.name,
    version_requested: input.version,
    version_resolved: resolved,
    description: doc.description,
    dist_tags: distTags,
    time_published: t,
    repository: repo,
    homepage:
      (typeof doc.versions?.[resolved]?.homepage === "string" ? doc.versions[resolved].homepage : undefined) ??
      doc.homepage,
    fetched_at: new Date().toISOString(),
  };
}

export interface ListReleasesSinceResult {
  [key: string]: unknown;
  owner: string;
  repo: string;
  since: string;
  releases: Array<{
    tag_name: string;
    published_at: string | null;
    html_url: string;
    body_excerpt: string;
  }>;
  count: number;
  fetched_at: string;
}

export async function listReleasesSinceOp(input: {
  owner: string;
  repo: string;
  since: string;
  since_version?: string;
}): Promise<ListReleasesSinceResult> {
  const all = await listReleases(input.owner, input.repo);
  const filtered = filterReleasesSince(all, input.since, input.since_version);
  return {
    owner: input.owner,
    repo: input.repo,
    since: input.since,
    releases: filtered.map((r) => ({
      tag_name: r.tag_name,
      published_at: r.published_at,
      html_url: r.html_url,
      body_excerpt: (r.body || "").slice(0, 2000),
    })),
    count: filtered.length,
    fetched_at: new Date().toISOString(),
  };
}

export interface SummarizeReleaseImpactResult {
  [key: string]: unknown;
  labels: string[];
  confidence: number;
  priority_score: number;
  matched_keywords: string[];
}

export function summarizeReleaseImpactOp(input: {
  release_body: string;
  tag: string;
  package_name: string;
}): SummarizeReleaseImpactResult {
  return summarizeReleaseImpact(input.release_body, input.tag, input.package_name);
}

export interface BuildDigestResult {
  [key: string]: unknown;
  baseline_date: string;
  markdown?: string;
  json?: unknown;
  packages_analyzed: number;
  truncated: boolean;
  sections: Array<{
    package: string;
    version: string;
    github?: { owner: string; repo: string } | null;
    releases: Array<{
      tag: string;
      url: string;
      published_at: string | null;
      impact: SummarizeReleaseImpactResult;
    }>;
    error?: string;
  }>;
  generated_at: string;
}

export async function buildDigestOp(input: {
  packages?: Array<{ name: string; version: string }>;
  lockfile_path?: string;
  lockfile_content?: string;
  baseline_date: string;
  since_version?: string;
  format: "markdown" | "json";
  include_transitive?: boolean;
}): Promise<BuildDigestResult> {
  const cwd = processCwd();
  let pairs: Array<{ name: string; version: string }> = [];

  if (!input.packages?.length && !input.lockfile_path && !input.lockfile_content) {
    throw new Error("Provide packages[] or lockfile_path / lockfile_content");
  }

  if (input.packages?.length) {
    pairs = input.packages;
  } else {
    const content = readLockfileContent(input.lockfile_path, input.lockfile_content, cwd);
    const parsed = parseLockfile(content, input.lockfile_path ?? "");
    const includeAll = input.include_transitive === true;
    if (includeAll) {
      pairs = Object.entries(parsed.packages).map(([name, version]) => ({ name, version }));
    } else if (parsed.direct.length > 0) {
      pairs = parsed.direct.map((name) => ({
        name,
        version: parsed.packages[name] || "",
      })).filter((p) => p.version);
    } else {
      pairs = Object.entries(parsed.packages).map(([name, version]) => ({ name, version }));
    }
  }

  let truncated = false;
  if (pairs.length > MAX_DIGEST_PACKAGES) {
    truncated = true;
    pairs = pairs.slice(0, MAX_DIGEST_PACKAGES);
  }

  const sections: BuildDigestResult["sections"] = [];

  for (const { name, version } of pairs) {
    const section: BuildDigestResult["sections"][0] = {
      package: name,
      version,
      releases: [],
    };
    try {
      const doc = await fetchNpmPackage(name);
      const resolved = resolvePinnedVersion(doc, version) || doc["dist-tags"]?.latest;
      if (!resolved || !doc.versions?.[resolved]) {
        section.error = `Could not resolve version ${version} for ${name}`;
        sections.push(section);
        continue;
      }
      const gh = getRepoFromPackage(doc, resolved);
      section.github = gh;
      if (!gh) {
        section.error = "No GitHub repository in npm metadata";
        sections.push(section);
        continue;
      }
      const rels = await listReleases(gh.owner, gh.repo);
      const filtered = filterReleasesSince(rels, input.baseline_date, input.since_version).slice(0, 15);
      for (const r of filtered) {
        const impact = summarizeReleaseImpact(r.body || "", r.tag_name, name);
        section.releases.push({
          tag: r.tag_name,
          url: r.html_url,
          published_at: r.published_at,
          impact: {
            labels: impact.labels,
            confidence: impact.confidence,
            priority_score: impact.priority_score,
            matched_keywords: impact.matched_keywords,
          },
        });
      }
    } catch (e) {
      section.error = e instanceof Error ? e.message : String(e);
    }
    sections.push(section);
  }

  const result: BuildDigestResult = {
    baseline_date: input.baseline_date,
    packages_analyzed: pairs.length,
    truncated,
    sections,
    generated_at: new Date().toISOString(),
  };

  if (input.format === "json") {
    result.json = { sections: result.sections, truncated, baseline_date: input.baseline_date };
  } else {
    result.markdown = renderDigestMarkdown(result);
  }

  return result;
}

function renderDigestMarkdown(d: BuildDigestResult): string {
  const lines: string[] = [
    `# Release Radar digest`,
    ``,
    `- Baseline: ${d.baseline_date}`,
    `- Packages: ${d.packages_analyzed}${d.truncated ? " (truncated to " + MAX_DIGEST_PACKAGES + ")" : ""}`,
    `- Generated: ${d.generated_at}`,
    ``,
  ];

  for (const s of d.sections) {
    lines.push(`## ${s.package}@${s.version}`);
    if (s.error) {
      lines.push(`- ⚠️ ${s.error}`);
      lines.push("");
      continue;
    }
    if (s.github) {
      lines.push(`- Repo: \`${s.github.owner}/${s.github.repo}\``);
    }
    if (!s.releases.length) {
      lines.push(`- No releases in window (or none fetched).`);
    } else {
      lines.push(`| Tag | Priority | Labels | Link |`);
      lines.push(`|-----|----------|--------|------|`);
      for (const r of s.releases) {
        const labels = r.impact.labels.join(", ");
        lines.push(
          `| ${r.tag} | ${r.impact.priority_score} | ${labels} | [notes](${r.url}) |`
        );
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export interface DiffLockfilesResult {
  [key: string]: unknown;
  added: Array<{ name: string; version: string }>;
  removed: Array<{ name: string; version: string }>;
  changed: Array<{
    name: string;
    from: string;
    to: string;
    /** From semver.diff — includes premajor, prepatch, etc. */
    change_type: string;
  }>;
}

export function diffLockfilesOp(input: {
  lock_a_path?: string;
  lock_a_content?: string;
  lock_b_path?: string;
  lock_b_content?: string;
}): DiffLockfilesResult {
  const cwd = processCwd();
  const a = parseLockfile(readLockfileContent(input.lock_a_path, input.lock_a_content, cwd), input.lock_a_path ?? "");
  const b = parseLockfile(readLockfileContent(input.lock_b_path, input.lock_b_content, cwd), input.lock_b_path ?? "");
  const namesA = new Set(Object.keys(a.packages));
  const namesB = new Set(Object.keys(b.packages));

  const added: DiffLockfilesResult["added"] = [];
  const removed: DiffLockfilesResult["removed"] = [];
  const changed: DiffLockfilesResult["changed"] = [];

  for (const n of namesB) {
    if (!namesA.has(n)) {
      added.push({ name: n, version: b.packages[n] });
    }
  }
  for (const n of namesA) {
    if (!namesB.has(n)) {
      removed.push({ name: n, version: a.packages[n] });
    }
  }
  for (const n of namesA) {
    if (!namesB.has(n)) continue;
    const va = a.packages[n];
    const vb = b.packages[n];
    if (va === vb) continue;
    const ca = semver.coerce(va);
    const cb = semver.coerce(vb);
    let change_type = "unknown";
    if (ca && cb) {
      const d = semver.diff(ca, cb);
      change_type = d === null ? "unknown" : d;
    }
    changed.push({ name: n, from: va, to: vb, change_type });
  }

  return { added, removed, changed };
}
