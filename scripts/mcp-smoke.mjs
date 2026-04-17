/**
 * Minimal MCP Streamable HTTP smoke test (no bash/curl escaping issues on Windows).
 * Usage: node scripts/mcp-smoke.mjs [baseUrl]
 */
const base = process.argv[2] || "http://127.0.0.1:8080";
const headers = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

async function rpc(id, method, params = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} HTTP ${res.status}: ${text}`);
  }
  return JSON.parse(text);
}

const health = await fetch(`${base.replace(/\/$/, "")}/health`);
if (!health.ok) throw new Error("health failed");
console.log("health:", await health.json());

const init = await rpc(1, "initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "mcp-smoke", version: "1.0.0" },
});
if (init.error) throw new Error(JSON.stringify(init.error));
console.log("initialize: ok", init.result?.serverInfo?.name);

const tools = await rpc(2, "tools/list", {});
if (tools.error) throw new Error(JSON.stringify(tools.error));
const names = tools.result?.tools?.map((t) => t.name) ?? [];
console.log("tools:", names.length, names.slice(0, 3).join(", "), "...");

const call = await rpc(3, "tools/call", {
  name: "summarize_release_impact",
  arguments: {
    release_body: "fix: patch release",
    tag: "v1.0.1",
    package_name: "demo",
  },
});
if (call.error) throw new Error(JSON.stringify(call.error));
console.log("tools/call summarize_release_impact: ok");

console.log("\nMCP smoke test passed.");
