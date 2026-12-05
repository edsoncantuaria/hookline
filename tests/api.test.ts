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
  const cookie = res.headers["set-cookie"];
  return { cookie: String(cookie), user: res.json().user };
}

async function createApiKey(app: FastifyInstance, cookie: string, name = "test") {
  const res = await app.inject({
    method: "POST",
    url: "/api/panel/keys",
    headers: { cookie },
    payload: { name, scopes: ["ingest", "read"] },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; prefix: string; id: number };
}

describe("API", () => {
  let app: FastifyInstance;
  let dir: string;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-api-"));
    app = await buildApp(testConfig(dir));
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("registers, logs in, and returns me", async () => {
    const { cookie } = await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("alice@example.com");
    expect(me.json().organization.name).toBe("Acme");
  });

  it("rejects invalid login and duplicate email", async () => {
    await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    const bad = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: "wrong" },
    });
    expect(bad.statusCode).toBe(401);
    const dup = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { name: "A2", email: "alice@example.com", password: "password123", organizationName: "Acme2" },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("creates app, endpoint, sends message via v1 with idempotency and lists it", async () => {
    const { cookie } = await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    const key = await createApiKey(app, cookie);

    const appRes = await app.inject({
      method: "POST",
      url: "/v1/applications",
      headers: { authorization: `Bearer ${key.token}` },
      payload: { name: "Billing" },
    });
    expect(appRes.statusCode).toBe(201);
    const appUid = appRes.json().id;

    const epRes = await app.inject({
      method: "POST",
      url: "/v1/endpoints",
      headers: { authorization: `Bearer ${key.token}` },
      payload: {
        url: "http://127.0.0.1:9999/hook",
        description: "test",
        event_types: ["invoice.paid"],
        application_uid: appUid,
      },
    });
    expect(epRes.statusCode).toBe(201);
    expect(epRes.json().secret).toMatch(/^whsec_/);

    const msgPayload = { application_uid: appUid, event_type: "invoice.paid", payload: { id: 1 } };
    const m1 = await app.inject({
      method: "POST",
      url: "/v1/messages",
      headers: { authorization: `Bearer ${key.token}`, "idempotency-key": "k1" },
      payload: msgPayload,
    });
    expect(m1.statusCode).toBe(201);
    const m2 = await app.inject({
      method: "POST",
      url: "/v1/messages",
      headers: { authorization: `Bearer ${key.token}`, "idempotency-key": "k1" },
      payload: msgPayload,
    });
    expect(m2.statusCode).toBe(200);
    expect(m2.json().deduped).toBe(true);
    expect(m2.json().id).toBe(m1.json().id);

    const list = await app.inject({
      method: "GET",
      url: "/v1/messages",
      headers: { authorization: `Bearer ${key.token}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.length).toBe(1);
  });

  it("enforces scopes and rejects missing/invalid keys", async () => {
    const { cookie } = await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    // create read-only key
    const res = await app.inject({
      method: "POST",
      url: "/api/panel/keys",
      headers: { cookie },
      payload: { name: "ro", scopes: ["read"] },
    });
    const token = res.json().token as string;

    const noAuth = await app.inject({ method: "POST", url: "/v1/applications", payload: { name: "X" } });
    expect(noAuth.statusCode).toBe(401);

    const bad = await app.inject({
      method: "POST",
      url: "/v1/applications",
      headers: { authorization: "Bearer hk_nope" },
      payload: { name: "X" },
    });
    expect(bad.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: "POST",
      url: "/v1/applications",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "X" },
    });
    expect(forbidden.statusCode).toBe(403);

    const okRead = await app.inject({
      method: "GET",
      url: "/v1/messages",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(okRead.statusCode).toBe(200);
  });

  it("prevents IDOR across organizations", async () => {
    const a = await registerAndLogin(app, "Alice", "alice@example.com", "Acme");
    const b = await registerAndLogin(app, "Bob", "bob@example.com", "Beta");

    // Alice creates app+endpoint
    const appRes = await app.inject({
      method: "POST",
      url: "/api/panel/applications",
      headers: { cookie: a.cookie },
      payload: { name: "A1" },
    });
    const appUid = appRes.json().uid;
    const epRes = await app.inject({
      method: "POST",
      url: "/api/panel/endpoints",
      headers: { cookie: a.cookie },
      payload: { url: "http://127.0.0.1:9999/h", description: "a", eventTypes: ["*"], applicationUid: appUid },
    });
    expect(epRes.statusCode).toBe(201);
    const epUid = epRes.json().uid;

    // Bob cannot see Alice endpoint
    const bobList = await app.inject({ method: "GET", url: "/api/panel/endpoints", headers: { cookie: b.cookie } });
    expect(bobList.json().data.find((e: { uid: string }) => e.uid === epUid)).toBeUndefined();

    // Bob cannot patch Alice endpoint
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/panel/endpoints/${epUid}`,
      headers: { cookie: b.cookie },
      payload: { status: "paused" },
    });
    expect(patch.statusCode).toBe(404);

    // Bob cannot see Alice deliveries
    const bobDel = await app.inject({ method: "GET", url: "/api/panel/deliveries", headers: { cookie: b.cookie } });
    expect(bobDel.json().data.length).toBe(0);

    // v1 keys scoped to org
    const keyA = await createApiKey(app, a.cookie, "a");
    const keyB = await createApiKey(app, b.cookie, "b");
    const listA = await app.inject({
      method: "GET",
      url: "/v1/endpoints",
      headers: { authorization: `Bearer ${keyA.token}` },
    });
    expect(listA.json().data.length).toBe(1);
    const listB = await app.inject({
      method: "GET",
      url: "/v1/endpoints",
      headers: { authorization: `Bearer ${keyB.token}` },
    });
    expect(listB.json().data.length).toBe(0);
  });

  it("serves OpenAPI spec", async () => {
    const res = await app.inject({ method: "GET", url: "/api/openapi.json" });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/v1/messages"]).toBeTruthy();
    expect(spec.paths["/v1/endpoints"]).toBeTruthy();
    expect(spec.paths["/v1/deliveries/{id}/replay"]).toBeTruthy();
  });
});
