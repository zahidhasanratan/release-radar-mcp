import { describe, it, expect } from "vitest";
import { parseLockfileOp, summarizeReleaseImpactOp, diffLockfilesOp } from "../src/tools.js";

const MINIMAL_PACKAGE_LOCK = `{
  "lockfileVersion": 3,
  "name": "demo",
  "packages": {
    "": {
      "dependencies": {
        "semver": "^7.6.0"
      }
    },
    "node_modules/semver": {
      "version": "7.6.3",
      "resolved": "https://registry.npmjs.org/semver/-/semver-7.6.3.tgz"
    }
  }
}`;

describe("parse_lockfile", () => {
  it("parses package-lock v3", () => {
    const r = parseLockfileOp({ lockfile_content: MINIMAL_PACKAGE_LOCK });
    expect(r.format).toBe("package-lock");
    expect(r.packages["semver"]).toBe("7.6.3");
    expect(r.direct).toContain("semver");
  });
});

describe("summarize_release_impact", () => {
  it("flags security and breaking", () => {
    const r = summarizeReleaseImpactOp({
      release_body: "Security vulnerability CVE-2024-XXXXX fixed. BREAKING: removed legacy API.",
      tag: "v2.0.0",
      package_name: "semver",
    });
    expect(r.labels).toContain("security");
    expect(r.labels).toContain("breaking");
    expect(r.priority_score).toBeGreaterThan(50);
  });
});

describe("diff_lockfiles", () => {
  it("detects version bumps", () => {
    const a = MINIMAL_PACKAGE_LOCK;
    const b = MINIMAL_PACKAGE_LOCK.replace("7.6.3", "7.7.0");
    const r = diffLockfilesOp({ lock_a_content: a, lock_b_content: b });
    expect(r.changed.length).toBe(1);
    expect(r.changed[0].name).toBe("semver");
    expect(r.changed[0].to).toBe("7.7.0");
  });
});
