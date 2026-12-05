import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/server/app.js";
import { buildOpenApiSpec } from "../src/server/openapi.js";

interface RouteEntry {
  path: string;
  methods: string[];
}

const config = {
  port: 0,
  host: "127.0.0.1",
  nodeEnv: "test" as const,
  dbPath: "",
  baseUrl: "http://127.0.0.1:3000",
  sessionSecret: "check-openapi",
  rateLimitAuthPerMinute: 1000,
  rateLimitIngestPerMinute: 1000,
  mailMode: "log" as const,
  smtpHost: "",
  smtpPort: 587,
  smtpUser: "",
  smtpPass: "",
  smtpFrom: "Hookline <check@hookline.local>",
  resetDb: false,
  seed: false,
  allowPrivateNetworks: true,
  workerPollMs: 60_000,
  workerBatch: 1,
  timezone: "UTC",
};

function parseRouteTree(tree: string): RouteEntry[] {
  const stack: Array<{ depth: number; path: string }> = [];
  const entries: RouteEntry[] = [];
  for (const line of tree.split("\n")) {
    const match = /^(?<indent>[\s│]*)(?:├──|└──) (?<segment>\S+) \((?<methods>[^)]*)\)$/.exec(line);
    if (!match?.groups) continue;
    const depth = Math.floor(match.groups.indent.replace(/│/g, " ").length / 4);
    const segment = match.groups.segment;
    if (segment === "/") {
      stack.push({ depth, path: "/" });
      continue;
    }
    const parent = stack.filter((item) => item.depth < depth).at(-1)?.path ?? "/";
    const routePath =
      parent === "/"
        ? `/${segment.replace(/^\//, "")}`
        : `${parent}${segment.startsWith("/") ? segment : `/${segment}`}`;
    stack.push({ depth, path: routePath.replace(/\/+$/, "") || "/" });
    const methods = match.groups.methods
      .split(",")
      .map((method) => method.trim().toLowerCase())
      .filter((method) => method !== "head");
    entries.push({ path: routePath, methods: [...new Set(methods)] });
  }
  return entries;
}

function normalizePath(routePath: string): string {
  return routePath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

async function main(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-openapi-"));
  const app = await buildApp({ ...config, dbPath: path.join(dir, "check.sqlite") });
  try {
    await app.ready();
    const actual = parseRouteTree(app.printRoutes({ commonPrefix: false }))
      .map((entry) => ({ ...entry, path: normalizePath(entry.path) }))
      .filter((entry) => entry.path.startsWith("/v1/"));
    const specPaths = buildOpenApiSpec(config.baseUrl).paths as Record<string, Record<string, unknown>>;

    const problems: string[] = [];
    for (const entry of actual) {
      const documented = specPaths[entry.path];
      if (!documented) {
        problems.push(`route not in OpenAPI spec: ${entry.methods.join(",").toUpperCase()} ${entry.path}`);
        continue;
      }
      for (const method of entry.methods) {
        if (!documented[method]) problems.push(`method not in OpenAPI spec: ${method.toUpperCase()} ${entry.path}`);
      }
    }
    for (const [specPath, operations] of Object.entries(specPaths)) {
      const route = actual.find((entry) => entry.path === specPath);
      if (!route) {
        problems.push(`spec path without route: ${specPath}`);
        continue;
      }
      for (const method of Object.keys(operations)) {
        if (!route.methods.includes(method))
          problems.push(`spec method without route: ${method.toUpperCase()} ${specPath}`);
      }
    }

    if (problems.length > 0) {
      console.error("OpenAPI drift detected:\n" + problems.map((problem) => `  - ${problem}`).join("\n"));
      process.exitCode = 1;
      return;
    }
    console.log(`OpenAPI in sync: ${actual.length} /v1 routes match the spec.`);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

void main();
