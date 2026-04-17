import semver from "semver";

export interface ReleaseImpactResult {
  [key: string]: unknown;
  labels: ("breaking" | "security" | "feature" | "chore")[];
  confidence: number;
  priority_score: number;
  matched_keywords: string[];
}

const BREAKING = /\b(breaking change|BREAKING|incompatible|major bump|deprecated|remov(e|ed|al))\b/i;
const SECURITY = /\b(CVE|security|vulnerabilit|XSS|RCE|exploit)\b/i;
const FEATURE = /\b(feat(ure)?|new|add(s|ed)?)\b/i;
const CHORE = /\b(chore|deps?|bump|refactor|perf|test|docs?)\b/i;

export function summarizeReleaseImpact(releaseBody: string, tag: string, _packageName: string): ReleaseImpactResult {
  const body = releaseBody || "";
  const text = `${tag}\n${body}`;
  const labels = new Set<"breaking" | "security" | "feature" | "chore">();
  const matched: string[] = [];

  if (BREAKING.test(text)) {
    labels.add("breaking");
    matched.push("breaking");
  }
  if (SECURITY.test(text)) {
    labels.add("security");
    matched.push("security");
  }
  if (FEATURE.test(text)) {
    labels.add("feature");
    matched.push("feature");
  }
  if (CHORE.test(text)) {
    labels.add("chore");
    matched.push("chore");
  }
  if (labels.size === 0) {
    labels.add("chore");
    matched.push("chore");
  }

  let priority = 30;
  if (labels.has("security")) priority += 50;
  if (labels.has("breaking")) priority += 35;
  if (labels.has("feature")) priority += 10;
  if (labels.has("chore") && labels.size === 1) priority += 0;

  const coerced = semver.coerce(tag);
  if (coerced) {
    if (semver.major(coerced) > 0 && /(^v?0\.)/.test(tag) === false) {
      priority += 5;
    }
  }

  const confidence = Math.min(0.95, 0.35 + matched.length * 0.12 + (body.length > 80 ? 0.25 : 0));

  return {
    labels: [...labels],
    confidence,
    priority_score: Math.min(100, priority),
    matched_keywords: [...new Set(matched)],
  };
}
