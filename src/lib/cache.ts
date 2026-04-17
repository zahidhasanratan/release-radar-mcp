import NodeCache from "@cacheable/node-cache";

const npmCache = new NodeCache({ stdTTL: 300, checkperiod: 60 });
const githubCache = new NodeCache({ stdTTL: 900, checkperiod: 120 });

export function getCached<T>(kind: "npm" | "github", key: string): T | undefined {
  const c = kind === "npm" ? npmCache : githubCache;
  return c.get(key) as T | undefined;
}

export function setCached<T>(kind: "npm" | "github", key: string, value: T): void {
  const c = kind === "npm" ? npmCache : githubCache;
  c.set(key, value);
}
