import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { Request, Response } from "express";
import { z } from "zod";
import chalk from "chalk";
import {
  parseLockfileOp,
  fetchPackageMetadataOp,
  listReleasesSinceOp,
  summarizeReleaseImpactOp,
  buildDigestOp,
  diffLockfilesOp,
} from "./tools.js";

// ============================================================================
// Dev Logging Utilities
// ============================================================================

const isDev = process.env.NODE_ENV !== "production";

function timestamp(): string {
  return new Date().toLocaleTimeString("en-US", { hour12: false });
}

function formatLatency(ms: number): string {
  if (ms < 100) return chalk.green(`${ms}ms`);
  if (ms < 500) return chalk.yellow(`${ms}ms`);
  return chalk.red(`${ms}ms`);
}

function truncate(str: string, maxLen = 60): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 3) + "...";
}

function logRequest(method: string, params?: unknown): void {
  if (!isDev) return;

  const paramsStr = params ? chalk.gray(` ${truncate(JSON.stringify(params))}`) : "";
  console.log(`${chalk.gray(`[${timestamp()}]`)} ${chalk.cyan("→")} ${method}${paramsStr}`);
}

function logResponse(method: string, result: unknown, latencyMs: number): void {
  if (!isDev) return;

  const latency = formatLatency(latencyMs);

  if (method === "tools/call" && result) {
    const resultStr = typeof result === "string" ? result : JSON.stringify(result);
    console.log(
      `${chalk.gray(`[${timestamp()}]`)} ${chalk.green("←")} ${truncate(resultStr)} ${chalk.gray(`(${latency})`)}`
    );
  } else {
    console.log(`${chalk.gray(`[${timestamp()}]`)} ${chalk.green("✓")} ${method} ${chalk.gray(`(${latency})`)}`);
  }
}

function logError(method: string, error: unknown, latencyMs: number): void {
  const latency = formatLatency(latencyMs);

  let errorMsg: string;
  if (error instanceof Error) {
    errorMsg = error.message;
  } else if (typeof error === "object" && error !== null) {
    const rpcError = error as { message?: string; code?: number };
    errorMsg = rpcError.message || `Error ${rpcError.code || "unknown"}`;
  } else {
    errorMsg = String(error);
  }

  console.log(
    `${chalk.gray(`[${timestamp()}]`)} ${chalk.red("✖")} ${method} ${chalk.red(truncate(errorMsg))} ${chalk.gray(`(${latency})`)}`
  );
}

// ============================================================================
// MCP Server Setup
// ============================================================================

const server = new McpServer({
  name: "release-radar-mcp",
  version: "1.0.0",
});

const jsonRecord = z.record(z.string(), z.unknown());

server.registerTool(
  "parse_lockfile",
  {
    title: "Parse lockfile",
    description:
      "Parse package-lock.json, yarn.lock, pnpm-lock.yaml, or package.json into a normalized name→version map.",
    inputSchema: {
      lockfile_path: z.string().optional().describe("Path to lockfile relative to cwd (must stay under project root)"),
      lockfile_content: z.string().optional().describe("Raw lockfile contents if not using a path"),
      ecosystem: z.enum(["npm"]).optional().describe('Only "npm" supported in MVP'),
    },
    outputSchema: {
      format: z.string(),
      packages: jsonRecord,
      direct: z.array(z.string()),
      package_count: z.number(),
      warnings: z.array(z.string()),
    },
  },
  async (input) => {
    try {
      const output = parseLockfileOp(input);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: JSON.stringify({ error: message, suggestion: "Check path or paste lockfile_content." }) }],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "fetch_package_metadata",
  {
    title: "Fetch npm package metadata",
    description: "Resolve dist-tags, times, and GitHub repo from the npm registry.",
    inputSchema: {
      package_name: z.string().describe("npm package name (e.g. express or @types/node)"),
      version: z.string().optional().describe("Exact version or leave empty for latest"),
    },
    outputSchema: {
      name: z.string(),
      version_resolved: z.string(),
      dist_tags: jsonRecord,
      fetched_at: z.string(),
    },
  },
  async (input) => {
    try {
      const output = await fetchPackageMetadataOp(input);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: message,
              suggestion: "Verify the package exists on npm. Set GITHUB_TOKEN only for GitHub API tools — not required for npm.",
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "list_releases_since",
  {
    title: "List GitHub releases since date",
    description: "Fetch GitHub releases for a repo published after baseline_date (optional semver filter).",
    inputSchema: {
      owner: z.string().describe("GitHub org or user"),
      repo: z.string().describe("Repository name"),
      since: z.string().describe("ISO 8601 baseline datetime"),
      since_version: z.string().optional().describe("If set, filter tags newer than this semver"),
    },
    outputSchema: {
      count: z.number(),
      releases: z.array(jsonRecord),
      fetched_at: z.string(),
    },
  },
  async (input) => {
    try {
      const output = await listReleasesSinceOp(input);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: message,
              suggestion: "Set GITHUB_TOKEN in .env for higher rate limits. Confirm owner/repo and that releases exist.",
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "summarize_release_impact",
  {
    title: "Classify release notes",
    description: "Heuristic labels (breaking/security/feature/chore) and a priority score for a release body.",
    inputSchema: {
      release_body: z.string().describe("Release notes markdown/text"),
      tag: z.string().describe("Version tag (e.g. v2.0.0)"),
      package_name: z.string().describe("npm package name for context"),
    },
    outputSchema: {
      labels: z.array(z.string()),
      confidence: z.number(),
      priority_score: z.number(),
      matched_keywords: z.array(z.string()),
    },
  },
  async (input) => {
    try {
      const output = summarizeReleaseImpactOp(input);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: JSON.stringify({ error: message }) }],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "build_digest",
  {
    title: "Build release digest",
    description:
      "Given packages or a lockfile + baseline date, aggregate npm + GitHub releases into Markdown or JSON.",
    inputSchema: {
      packages: z
        .array(z.object({ name: z.string(), version: z.string() }))
        .optional()
        .describe("Explicit list of name@resolved version pairs"),
      lockfile_path: z.string().optional(),
      lockfile_content: z.string().optional(),
      baseline_date: z.string().describe("ISO date — include releases published after this"),
      since_version: z.string().optional(),
      format: z.enum(["markdown", "json"]).describe("Output format"),
      include_transitive: z.boolean().optional().describe("If true with lockfile, include all packages (default: direct only)"),
    },
    outputSchema: {
      packages_analyzed: z.number(),
      truncated: z.boolean(),
      generated_at: z.string(),
    },
  },
  async (input) => {
    try {
      const output = await buildDigestOp({
        ...input,
        format: input.format,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: message,
              suggestion: "Provide packages[] or lockfile_path / lockfile_content. Optional GITHUB_TOKEN helps avoid rate limits.",
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "diff_lockfiles",
  {
    title: "Diff two lockfiles",
    description: "Compare two lockfiles and list added, removed, and version-changed packages with semver change type.",
    inputSchema: {
      lock_a_path: z.string().optional(),
      lock_a_content: z.string().optional(),
      lock_b_path: z.string().optional(),
      lock_b_content: z.string().optional(),
    },
    outputSchema: {
      added: z.array(jsonRecord),
      removed: z.array(jsonRecord),
      changed: z.array(jsonRecord),
    },
  },
  async (input) => {
    try {
      const output = diffLockfilesOp(input);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: JSON.stringify({ error: message, suggestion: "Provide paths or contents for both lock A and B." }) }],
        isError: true,
      };
    }
  }
);

// ============================================================================
// Express App Setup
// ============================================================================

const app = express();
app.use(express.json());

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "healthy" });
});

app.post("/mcp", async (req: Request, res: Response) => {
  const startTime = Date.now();
  const body = req.body;

  const method = body?.method || "unknown";
  const params = body?.params;

  if (method === "tools/call") {
    const toolName = params?.name || "unknown";
    const toolArgs = params?.arguments;
    logRequest(`tools/call ${chalk.bold(toolName)}`, toolArgs);
  } else if (method !== "notifications/initialized") {
    logRequest(method, params);
  }

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  let responseBody = "";
  const originalWrite = res.write.bind(res) as typeof res.write;
  const originalEnd = res.end.bind(res) as typeof res.end;

  res.write = function (chunk: unknown, encodingOrCallback?: BufferEncoding | ((error: Error | null | undefined) => void), callback?: (error: Error | null | undefined) => void) {
    if (chunk) {
      responseBody += typeof chunk === "string" ? chunk : Buffer.from(chunk as ArrayBuffer).toString();
    }
    return originalWrite(chunk as string, encodingOrCallback as BufferEncoding, callback);
  };

  res.end = function (chunk?: unknown, encodingOrCallback?: BufferEncoding | (() => void), callback?: () => void) {
    if (chunk) {
      responseBody += typeof chunk === "string" ? chunk : Buffer.from(chunk as ArrayBuffer).toString();
    }

    if (method !== "notifications/initialized") {
      const latency = Date.now() - startTime;

      try {
        const rpcResponse = JSON.parse(responseBody) as { result?: unknown; error?: unknown };

        if (rpcResponse?.error) {
          logError(method, rpcResponse.error, latency);
        } else if (method === "tools/call") {
          const content = (rpcResponse?.result as { content?: Array<{ text?: string }> })?.content;
          const resultText = content?.[0]?.text;
          logResponse(method, resultText, latency);
        } else {
          logResponse(method, null, latency);
        }
      } catch {
        logResponse(method, null, latency);
      }
    }

    return originalEnd(chunk as string, encodingOrCallback as BufferEncoding, callback);
  };

  res.on("close", () => {
    transport.close();
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.use((_err: unknown, _req: Request, res: Response, _next: Function) => {
  res.status(500).json({ error: "Internal server error" });
});

const port = parseInt(process.env.PORT || "8080");
const httpServer = app.listen(port, () => {
  console.log();
  console.log(chalk.bold("MCP Server running on"), chalk.cyan(`http://localhost:${port}`));
  console.log(`  ${chalk.gray("Health:")} http://localhost:${port}/health`);
  console.log(`  ${chalk.gray("MCP:")}    http://localhost:${port}/mcp`);

  if (isDev) {
    console.log();
    console.log(chalk.gray("─".repeat(50)));
    console.log();
  }
});

process.on("SIGTERM", () => {
  console.log("Received SIGTERM, shutting down...");
  httpServer.close(() => {
    process.exit(0);
  });
});
