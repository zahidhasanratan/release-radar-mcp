import { readFileSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";
import yarnLockfile from "@yarnpkg/lockfile";
import YAML from "yaml";
import type { ParsedLockfile } from "./types.js";

function safeReadPath(lockfilePath: string, cwd: string): string {
  const abs = resolve(cwd, lockfilePath);
  const rel = relative(cwd, abs);
  if (rel.startsWith("..") || rel.includes("..")) {
    throw new Error("lockfile_path must stay within the working directory");
  }
  if (!existsSync(abs)) {
    throw new Error(`File not found: ${lockfilePath}`);
  }
  return readFileSync(abs, "utf8");
}

export function readLockfileContent(lockfilePath: string | undefined, lockfileContent: string | undefined, cwd: string): string {
  if (lockfileContent !== undefined && lockfileContent.length > 0) {
    return lockfileContent;
  }
  if (!lockfilePath) {
    throw new Error("Provide lockfile_path or lockfile_content");
  }
  return safeReadPath(lockfilePath, cwd);
}

function hintFromPath(p?: string): string {
  if (!p) return "";
  if (p.includes("yarn.lock")) return "yarn";
  if (p.includes("pnpm-lock")) return "pnpm";
  if (p.includes("package-lock")) return "package-lock";
  if (p.endsWith("package.json")) return "package-json";
  return "";
}

export function parseLockfile(content: string, filenameHint = ""): ParsedLockfile {
  const hint = filenameHint || hintFromPath("");
  const trimmed = content.trim();

  if (trimmed.startsWith("{")) {
    try {
      const data = JSON.parse(trimmed) as Record<string, unknown>;
      if (data.lockfileVersion !== undefined && data.packages !== undefined) {
        return parsePackageLock(data);
      }
      if (data.name !== undefined && (data.dependencies !== undefined || data.devDependencies !== undefined)) {
        return parsePackageJsonOnly(data);
      }
    } catch {
      // fall through
    }
  }

  if (trimmed.includes("lockfileVersion:") && trimmed.includes("importers:")) {
    return parsePnpmLockYaml(trimmed);
  }

  if (hint === "pnpm" || (trimmed.startsWith("lockfileVersion:") && trimmed.includes("packages:"))) {
    const pnpmTry = parsePnpmLockYaml(trimmed);
    if (pnpmTry.packages && Object.keys(pnpmTry.packages).length > 0) {
      return pnpmTry;
    }
  }

  if (trimmed.includes("yarn lockfile v1") || hint === "yarn") {
    return parseYarnLockfile(trimmed);
  }

  // Try yarn anyway
  if (trimmed.includes("yarn lockfile")) {
    return parseYarnLockfile(trimmed);
  }

  throw new Error(
    "Unrecognized lockfile format. Supported: package-lock.json (v2/v3), yarn.lock, pnpm-lock.yaml, or package.json"
  );
}

function parsePackageJsonOnly(data: Record<string, unknown>): ParsedLockfile {
  const deps = data.dependencies as Record<string, string> | undefined;
  const devDeps = data.devDependencies as Record<string, string> | undefined;
  const packages: Record<string, string> = {};
  const direct: string[] = [];
  if (deps) {
    for (const [k, v] of Object.entries(deps)) {
      packages[k] = v;
      direct.push(k);
    }
  }
  if (devDeps) {
    for (const [k, v] of Object.entries(devDeps)) {
      packages[k] = v;
      if (!direct.includes(k)) direct.push(k);
    }
  }
  return {
    format: "package-json",
    packages,
    direct,
    warnings: ["Versions are semver ranges from package.json only (not fully resolved)."],
  };
}

function parsePackageLock(data: Record<string, unknown>): ParsedLockfile {
  const packages: Record<string, string> = {};
  const pkgs = data.packages as Record<string, Record<string, unknown>> | undefined;
  if (!pkgs) {
    throw new Error("Invalid package-lock.json: missing packages");
  }
  const root = pkgs[""] || {};
  const rootDeps = {
    ...((root.dependencies as Record<string, string>) || {}),
    ...((root.devDependencies as Record<string, string>) || {}),
    ...((root.optionalDependencies as Record<string, string>) || {}),
  };
  const direct = Object.keys(rootDeps);

  for (const [path, meta] of Object.entries(pkgs)) {
    if (path === "" || !meta || typeof meta !== "object") continue;
    const version = meta.version as string | undefined;
    if (!version) continue;
    const nameFromPath = path.split("node_modules/").pop();
    if (!nameFromPath) continue;
    const pkgName = nameFromPath.includes("/") ? nameFromPath : nameFromPath;
    packages[pkgName] = version;
  }

  return {
    format: "package-lock",
    packages,
    direct,
    warnings: [],
  };
}

function parseYarnLockfile(content: string): ParsedLockfile {
  const result = yarnLockfile.parse(content);
  if (result.type !== "success" || !result.object) {
    throw new Error(`yarn.lock parse failed: ${result.type}`);
  }
  const packages: Record<string, string> = {};
  const direct: string[] = [];
  for (const [key, entry] of Object.entries(result.object)) {
    const rec = entry as { version?: string };
    if (!rec.version) continue;
    const name = extractYarnPackageName(key);
    if (!name) continue;
    packages[name] = rec.version;
    direct.push(name);
  }
  return {
    format: "yarn",
    packages,
    direct: [...new Set(direct)],
    warnings: [],
  };
}

function extractYarnPackageName(key: string): string | null {
  const at = key.lastIndexOf("@");
  if (at <= 0) return null;
  return key.slice(0, at);
}

function parsePnpmLockYaml(content: string): ParsedLockfile {
  const doc = YAML.parse(content) as Record<string, unknown>;
  const packages: Record<string, string> = {};
  const direct: string[] = [];
  const importers = doc.importers as Record<string, { dependencies?: Record<string, { version?: string }> }> | undefined;
  const root = importers?.["."];
  if (root?.dependencies) {
    for (const [name, spec] of Object.entries(root.dependencies)) {
      if (spec?.version) {
        packages[name] = spec.version;
        direct.push(name);
      }
    }
  }
  const pkgs = doc.packages as Record<string, { version?: string }> | undefined;
  if (pkgs) {
    for (const [k, meta] of Object.entries(pkgs)) {
      if (!meta?.version) continue;
      const name = extractPnpmNameFromKey(k);
      if (name) {
        packages[name] = meta.version;
      }
    }
  }
  return {
    format: "pnpm",
    packages,
    direct: [...new Set(direct)],
    warnings: direct.length === 0 ? ["Could not read importer dependencies; using packages snapshot only"] : [],
  };
}

/** pnpm package key: may include registry path prefix */
function extractPnpmNameFromKey(key: string): string | null {
  const segment = key.includes("/") ? (key.split("/").pop() as string) : key;
  const at = segment.lastIndexOf("@");
  if (at <= 0) return null;
  return segment.slice(0, at);
}

export { safeReadPath };
