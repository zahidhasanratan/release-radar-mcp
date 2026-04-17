#!/usr/bin/env bash
# Streamable HTTP smoke test. Requires a running server (e.g. `npm run build && PORT=8080 node dist/index.js`).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
npm run build
node scripts/mcp-smoke.mjs "${MCP_URL:-http://127.0.0.1:8080}"
