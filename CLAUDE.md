# release-radar-mcp

## Layout

- `src/index.ts` — Express + `StreamableHTTPServerTransport` + tool registration (keep dev logging).
- `src/tools.ts` — Pure handlers for MCP tools (`parse_lockfile`, `fetch_package_metadata`, etc.).
- `src/lib/` — npm + GitHub clients, in-memory cache, lockfile parsers, digest heuristics.

## Commands

- `npm run dev` — `tsx watch src/index.ts` (default port from `PORT` or `8080`).
- `npm run build` / `npm start` — production compile + `node dist/index.js`.
- `npm test` — vitest (lockfile + diff + summarize heuristics).
- `npm run smoke` — `node scripts/mcp-smoke.mjs` (requires server already up).
- `mcpize dev` / `mcpize dev --playground` — MCPize local dev + browser playground.
- `mcpize doctor` / `mcpize deploy` — ship to MCPize Cloud.

## Environment

- `PORT` — HTTP port (Cloud Run / MCPize set this automatically).
- `GITHUB_TOKEN` — optional; raises GitHub REST rate limits for release listing.

## Adding a tool

1. Implement a function in `src/tools.ts` returning `{ content, structuredContent }` (and `isError` on failure).
2. Register with `server.registerTool("snake_name", { title, description, inputSchema, outputSchema }, handler)` in `src/index.ts`.
3. Extend `tests/tools.test.ts` or add fixtures.
4. Re-run `npm run build` and smoke test.

## Notes

- `@yarnpkg/lockfile` is CJS — import default: `import yarnLockfile from "@yarnpkg/lockfile"` then `yarnLockfile.parse`.
- Use `node scripts/mcp-smoke.mjs` for MCP checks on Windows (curl JSON escaping is brittle).
