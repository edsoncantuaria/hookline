import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { buildApp } from "../src/server/app.js";
import type { FastifyInstance } from "fastify";

function testConfig(dir: string) {
  return {
    port: 0,
    host: "127.0.0.1",
    nodeEnv: "test" as const,
    dbPath: path.join(dir, "test.sqlite"),
    baseUrl: "http://127.0.0.1:3000",
    sessionSecret: "test-secret",
    rateLimitAuthPerMinute: 1000,
    rateLimitIngestPerMinute: 1000,
    mailMode: "log" as const,
    smtpHost: "",
    smtpPort: 587,
    smtpUser: "",
    smtpPass: "",
    smtpFrom: "Hookline <test@hookline.local>",
    resetDb: false,
    seed: false,
    allowPrivateNetworks: true,
    workerPollMs: 60_000,
    workerBatch: 1,
    timezone: "UTC",
  };
}

async function registerAndLogin(app: FastifyInstance, name: string, email: string, org: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { name, email, password: "password123", organizationName: org },
  });
  expect(res.statusCode).toBe(201);
  return { cookie: String(res.headers["set-cookie"]) };
}

async function createApiKey(app: FastifyInstance, cookie: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/panel/keys",
    headers: { cookie },
    payload: { name: "k", scopes: ["ingest", "read"] },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string };
}

describe("overview counts", () => {
  let app: FastifyInstance;
  let dir: string;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-overview-"));
    app = await buildApp(testConfig(dir));
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("matches delivery counts by status including delivering", async () => {
    const { cookie } = await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    const key = await createApiKey(app, cookie);
    const appRes = await app.inject({
      method: "POST",
      url: "/v1/applications",
      headers: { authorization: `Bearer ${key.token}` },
      payload: { name: "Billing" },
    });
    const appUid = appRes.json().id as string;
    const epRes = await app.inject({
      method: "POST",
      url: "/v1/endpoints",
      headers: { authorization: `Bearer ${key.token}` },
      payload: { url: "http://127.0.0.1:9999/hook", description: "test", event_types: ["*"], application_uid: appUid },
    });
    expect(epRes.statusCode).toBe(201);

    // create 4 deliveries
    for (const n of [1, 2, 3, 4]) {
      const r = await app.inject({
        method: "POST",
        url: "/v1/messages",
        headers: { authorization: `Bearer ${key.token}` },
        payload: { application_uid: appUid, event_type: "invoice.paid", payload: { n } },
      });
      expect(r.statusCode).toBe(201);
    }

    // Force statuses: 1 succeeded, 1 retrying, 1 delivering, 1 dead
    const db = (
      app as unknown as {
        deps: {
          db: {
            prepare: (sql: string) => {
              run: (...args: unknown[]) => unknown;
              all: (...args: unknown[]) => unknown[];
              get: (...args: unknown[]) => unknown;
            };
          };
        };
      }
    ).deps.db;
    const ids = (
      db.prepare("SELECT id, status FROM deliveries ORDER BY id ASC").all() as Array<{ id: number; status: string }>
    ).map((r) => r.id);
    expect(ids).toHaveLength(4);
    db.prepare("UPDATE deliveries SET status='succeeded' WHERE id=?").run(ids[0]);
    db.prepare("UPDATE deliveries SET status='retrying' WHERE id=?").run(ids[1]);
    db.prepare("UPDATE deliveries SET status='delivering' WHERE id=?").run(ids[2]);
    db.prepare("UPDATE deliveries SET status='dead' WHERE id=?").run(ids[3]);

    // add attempts so "tentativas em cada status" is also real
    db.prepare(
      "INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at) VALUES (?,1,'succeeded',200,5,'{}',NULL,'{}','{}',datetime('now'))",
    ).run(ids[0]);
    db.prepare(
      "INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at) VALUES (?,1,'failed',500,5,'{}','boom','{}','{}',datetime('now'))",
    ).run(ids[1]);
    db.prepare(
      "INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at) VALUES (?,1,'failed',500,5,'{}','boom','{}','{}',datetime('now'))",
    ).run(ids[3]);

    const overview = await app.inject({ method: "GET", url: "/api/panel/overview", headers: { cookie } });
    expect(overview.statusCode).toBe(200);
    const body = overview.json() as { total: number; succeeded: number; failed: number; retrying: number };

    const byStatus = db
      .prepare("SELECT status, COUNT(*) as n FROM deliveries GROUP BY status ORDER BY status")
      .all() as Array<{ status: string; n: number }>;
    const count = (statuses: string[]) =>
      byStatus.filter((r) => statuses.includes(r.status)).reduce((a, r) => a + r.n, 0);

    expect(body.total).toBe(4);
    expect(body.succeeded).toBe(count(["succeeded"]));
    expect(body.retrying).toBe(count(["retrying", "pending", "delivering"]));
    expect(body.failed).toBe(count(["failed", "dead"]));
    // explicit expected values
    expect(body.succeeded).toBe(1);
    expect(body.retrying).toBe(2); // retrying + delivering
    expect(body.failed).toBe(1);
  });
});
