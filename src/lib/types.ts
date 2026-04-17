/** Shared types for Release Radar MCP */

export interface NpmPackageDoc {
  name: string;
  description?: string;
  homepage?: string;
  "dist-tags"?: Record<string, string>;
  time?: Record<string, string>;
  versions?: Record<string, { repository?: unknown; homepage?: string; [key: string]: unknown }>;
  repository?: unknown;
}

export interface GithubRelease {
  tag_name: string;
  published_at: string | null;
  html_url: string;
  body: string | null;
}

export interface ParsedLockfile {
  format: "package-lock" | "yarn" | "pnpm" | "package-json";
  packages: Record<string, string>;
  /** Top-level dependency names when derivable */
  direct: string[];
  warnings: string[];
}
