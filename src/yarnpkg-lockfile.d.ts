declare module "@yarnpkg/lockfile" {
  const lockfile: {
    parse(content: string): { type: "success" | "merge" | "conflict"; object?: Record<string, { version?: string }> };
  };
  export default lockfile;
}
