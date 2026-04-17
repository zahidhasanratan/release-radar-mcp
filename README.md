# release-radar-mcp

[![Available on MCPize](https://img.shields.io/badge/MCPize-Available-blue)](https://mcpize.com/mcp/release-radar-mcp)

**Release Radar** — turn a `package-lock.json` / `yarn.lock` / `pnpm-lock.yaml` (or `package.json`) into a digest of **npm metadata + GitHub releases** since a baseline date, with heuristic **breaking / security / feature** labels.

See PRD: [`mcp-brief-release-radar-mcp.md`](./mcp-brief-release-radar-mcp.md).

**Repository layout:** the app and `package.json` live at the **repo root** (not in a nested `release-radar-mcp/` folder). You can rename the folder on disk from `mcpserver` to `release-radar-mcp` to match the package name. If an empty `release-radar-mcp/` folder is left over from a move, delete it locally — Git does not track empty directories.

### Push to GitHub

```bash
git remote add origin https://github.com/YOUR_USER/release-radar-mcp.git
git branch -M main
git push -u origin main
```

Create the empty repo on GitHub first, or use `gh repo create release-radar-mcp --private --source=. --push`.

## Hosted on MCPize

- **Marketplace:** [mcpize.com/mcp/release-radar-mcp](https://mcpize.com/mcp/release-radar-mcp)
- **Gateway (Streamable HTTP):** `https://release-radar-mcp.mcpize.run/mcp`

Add the hosted server in your MCP client using the gateway URL above (follow your client’s HTTP MCP setup; MCPize may prompt for login when connecting).

## Tools

| Tool | Purpose |
|------|---------|
| `parse_lockfile` | Parse lockfile or `package.json` → package → pinned or ranged version map |
| `fetch_package_metadata` | npm registry metadata + resolved GitHub repo |
| `list_releases_since` | GitHub releases after an ISO date (optional semver filter) |
| `summarize_release_impact` | Classify release notes + priority score |
| `build_digest` | Orchestrate npm + GitHub into Markdown or JSON (caps at 40 packages per call) |
| `diff_lockfiles` | Added / removed / changed packages between two lockfiles |

## Quick start

```bash
npm install
npm run build
set PORT=8080
node dist/index.js
```

- Health: `http://localhost:8080/health`  
- MCP (Streamable HTTP): `http://localhost:8080/mcp`

Or use MCPize:

```bash
mcpize dev
mcpize dev --playground
```

## Configuration

Copy `.env.example` → `.env`. Optional:

| Variable | Purpose |
|----------|---------|
| `GITHUB_TOKEN` | Higher GitHub API rate limits for `list_releases_since` / `build_digest` |
| `PORT` | Listen port (default `8080`) |

## Development

```bash
npm run dev       # tsx watch src/index.ts
npm run build     # tsc
npm test          # vitest
npm run smoke     # MCP smoke (server must already be listening on PORT)
```

### Protocol smoke

With the server running on `http://127.0.0.1:8080`:

```bash
node scripts/mcp-smoke.mjs http://127.0.0.1:8080
```

`test-mcp.sh` runs `npm run build` and the same smoke helper (point `MCP_URL` at your server).

## Deploy

```bash
mcpize login
mcpize doctor
mcpize deploy
```

### Marketplace publish

```bash
mcpize publish --auto --pricing 'Free: 20 requests/day. Pro $9/mo: 200 requests/day'
```

Use **single quotes** around `--pricing` on PowerShell so `$` is not expanded.

## License

MIT
