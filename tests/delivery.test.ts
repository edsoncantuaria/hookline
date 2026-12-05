import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { openDatabase, migrate } from "../src/server/db/database.js";
import { createMessageAndDeliveriesSafe } from "../src/server/lib/service.js";
import { claimNextDelivery, processDelivery, recoverStaleLeases, replayDelivery } from "../src/server/lib/delivery.js";
import { makeWebhookSecret } from "../src/server/lib/webhook-signature.js";
import type { Db } from "../src/server/db/database.js";

function tmpDb(): { db: Db; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-test-"));
  const db = openDatabase(path.join(dir, "test.sqlite"));
  migrate(db, path.resolve(process.cwd(), "migrations"));
  return { db, dir };
}

function seedOrg(db: Db) {
  const now = new Date().toISOString();
  const orgId = Number(
    db.prepare("INSERT INTO organizations (name, slug, created_at) VALUES ('Org','org',?)").run(now).lastInsertRowid,
  );
  const appId = Number(
    db
      .prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, 'App', 'app_test', ?)")
      .run(orgId, now).lastInsertRowid,
  );
  return { orgId, appId };
}

function insertEndpoint(
  db: Db,
  orgId: number,
  appId: number,
  url: string,
  extra?: { status?: string; secret?: string },
) {
  const now = new Date().toISOString();
  const secret = extra?.secret ?? makeWebhookSecret();
  const uid = `ep_${Math.random().toString(16).slice(2)}`;
  const id = Number(
    db
      .prepare(
        `INSERT INTO endpoints (organization_id, application_id, uid, description, url, secret, status, event_types_json, created_at, updated_at)
     VALUES (?, ?, ?, '', ?, ?, ?, '["*"]', ?, ?)`,
      )
      .run(orgId, appId, uid, url, secret, extra?.status ?? "active", now, now).lastInsertRowid,
  );
  return { id, uid, secret };
}

function startServer(
  handler: (
    req: http.IncomingMessage,
    body: string,
  ) =>
    | { status: number; body?: string; headers?: Record<string, string> }
    | Promise<{ status: number; body?: string; headers?: Record<string, string> }>,
) {
  const requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const body = Buffer.concat(chunks).toString("utf8");
    requests.push({ method: req.method ?? "GET", url: req.url ?? "/", headers: req.headers, body });
    const out = await handler(req, body);
    res.writeHead(out.status, out.headers ?? { "content-type": "application/json" });
    res.end(out.body ?? '{"ok":true}');
  });
  return new Promise<{ server: http.Server; requests: typeof requests; url: string }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ server, requests, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe("delivery engine", () => {
  let db: Db;
  let dir: string;
  beforeEach(() => {
    ({ db, dir } = tmpDb());
  });
  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("delivers to a real HTTP test server and records attempt", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({ status: 200, body: '{"received":true}' }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "invoice.paid",
        payload: { id: 1 },
      });
      expect(msg.deliveryIds.length).toBe(1);

      const claimed = claimNextDelivery(db, new Date());
      expect(claimed?.id).toBe(msg.deliveryIds[0]!);

      const result = await processDelivery(claimed!.id, {
        db,
        clock: { now: () => new Date("2026-01-01T00:00:00Z") },
        allowPrivateNetworks: true,
      });
      expect(result).toBe("succeeded");

      const delivery = db.prepare("SELECT * FROM deliveries WHERE id=?").get(msg.deliveryIds[0]!) as Record<
        string,
        unknown
      >;
      expect(delivery.status).toBe("succeeded");
      expect(delivery.last_http_status).toBe(200);
      expect(delivery.last_latency_ms).toBeTypeOf("number");

      const attempts = db.prepare("SELECT * FROM attempts WHERE delivery_id=?").all(msg.deliveryIds[0]!) as Array<
        Record<string, unknown>
      >;
      expect(attempts.length).toBe(1);
      expect(attempts[0]!.status).toBe("succeeded");

      expect(srv.requests.length).toBe(1);
      expect(srv.requests[0]!.headers["webhook-id"]).toBe(msg.uid);
      expect(srv.requests[0]!.headers["webhook-signature"]).toMatch(/^v1,/);
      expect(srv.requests[0]!.headers["user-agent"]).toBe("Hookline/0.1.0");
    } finally {
      srv.server.close();
    }
  });

  it("retries on failure then succeeds (fails N times then accepts)", async () => {
    const { orgId, appId } = seedOrg(db);
    let count = 0;
    const srv = await startServer(() => {
      count++;
      if (count <= 2) return { status: 500, body: '{"error":"boom"}' };
      return { status: 200, body: '{"ok":true}' };
    });
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "order.created",
        payload: { n: 1 },
      });
      const deliveryId = msg.deliveryIds[0]!;

      const clock = { now: () => new Date("2026-01-01T00:00:00Z") };
      const deps = { db, clock, allowPrivateNetworks: true, random: () => 0.5 };

      // attempt 1: fails
      let claimed = claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      expect(claimed?.id).toBe(deliveryId);
      let r = await processDelivery(deliveryId, deps);
      expect(r).toBe("retrying");
      let d = db.prepare("SELECT * FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>;
      expect(d.status).toBe("retrying");
      expect(d.attempt_count).toBe(1);
      expect(d.next_attempt_at).toBe("2026-01-01T00:00:05.000Z");

      // not due yet
      expect(claimNextDelivery(db, new Date("2026-01-01T00:00:04Z"))).toBeNull();
      // due
      claimed = claimNextDelivery(db, new Date("2026-01-01T00:00:05Z"));
      expect(claimed?.id).toBe(deliveryId);
      r = await processDelivery(deliveryId, { ...deps, clock: { now: () => new Date("2026-01-01T00:00:05Z") } });
      expect(r).toBe("retrying");
      d = db.prepare("SELECT * FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>;
      expect(d.attempt_count).toBe(2);

      // third attempt succeeds
      claimed = claimNextDelivery(db, new Date("2026-01-01T00:05:05Z"));
      expect(claimed?.id).toBe(deliveryId);
      r = await processDelivery(deliveryId, { ...deps, clock: { now: () => new Date("2026-01-01T00:05:05Z") } });
      expect(r).toBe("succeeded");
      d = db.prepare("SELECT * FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>;
      expect(d.status).toBe("succeeded");
      expect(d.attempt_count).toBe(3);

      const attempts = db
        .prepare("SELECT status, http_status FROM attempts WHERE delivery_id=? ORDER BY attempt_number")
        .all(deliveryId) as Array<Record<string, unknown>>;
      expect(attempts).toEqual([
        { status: "failed", http_status: 500 },
        { status: "failed", http_status: 500 },
        { status: "succeeded", http_status: 200 },
      ]);
    } finally {
      srv.server.close();
    }
  });

  it("410 disables endpoint", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({ status: 410, body: "gone" }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "x.y",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;
      claimNextDelivery(db, new Date());
      await processDelivery(deliveryId, { db, clock: { now: () => new Date() }, allowPrivateNetworks: true });

      const endpoint = db.prepare("SELECT status, disabled_reason FROM endpoints WHERE id=?").get(_ep.id) as Record<
        string,
        unknown
      >;
      expect(endpoint.status).toBe("disabled");
      expect(endpoint.disabled_reason).toBe("disabled_410");
    } finally {
      srv.server.close();
    }
  });

  it("disables endpoint after 5-day failure streak", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({ status: 500, body: "err" }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      // First failure at day 0
      const msg1 = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: { n: 1 },
      });
      claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      await processDelivery(msg1.deliveryIds[0]!, {
        db,
        clock: { now: () => new Date("2026-01-01T00:00:00Z") },
        allowPrivateNetworks: true,
        random: () => 0.5,
      });
      let endpoint = db.prepare("SELECT status, first_failure_at FROM endpoints WHERE id=?").get(_ep.id) as Record<
        string,
        unknown
      >;
      expect(endpoint.status).toBe("active");
      expect(endpoint.first_failure_at).toBe("2026-01-01T00:00:00.000Z");

      // Another failure after 5 days -> should disable
      const msg2 = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: { n: 2 },
      });
      claimNextDelivery(db, new Date("2026-01-06T00:00:01Z"));
      await processDelivery(msg2.deliveryIds[0]!, {
        db,
        clock: { now: () => new Date("2026-01-06T00:00:01Z") },
        allowPrivateNetworks: true,
        random: () => 0.5,
      });
      endpoint = db.prepare("SELECT status, disabled_reason FROM endpoints WHERE id=?").get(_ep.id) as Record<
        string,
        unknown
      >;
      expect(endpoint.status).toBe("disabled");
      expect(endpoint.disabled_reason).toBe("disabled_failure_streak");
    } finally {
      srv.server.close();
    }
  });

  it("manual replay works", async () => {
    const { orgId, appId } = seedOrg(db);
    let count = 0;
    const srv = await startServer(() => {
      count++;
      if (count === 1) return { status: 500, body: "err" };
      return { status: 200, body: "ok" };
    });
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;
      claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      await processDelivery(deliveryId, {
        db,
        clock: { now: () => new Date("2026-01-01T00:00:00Z") },
        allowPrivateNetworks: true,
        random: () => 0.5,
        policy: { maxAttempts: 1, delaysMs: [1000], jitterRatio: 0 },
      });
      expect(
        (db.prepare("SELECT status FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>).status,
      ).toBe("dead");

      replayDelivery(db, deliveryId, new Date("2026-01-01T00:01:00Z"));
      const claimed = claimNextDelivery(db, new Date("2026-01-01T00:01:00Z"));
      expect(claimed?.id).toBe(deliveryId);
      await processDelivery(deliveryId, {
        db,
        clock: { now: () => new Date("2026-01-01T00:01:00Z") },
        allowPrivateNetworks: true,
      });
      expect(
        (db.prepare("SELECT status FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>).status,
      ).toBe("succeeded");
    } finally {
      srv.server.close();
    }
  });

  it("recovers stale leases after crash", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({ status: 200, body: "ok" }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;
      // make due time deterministic
      db.prepare("UPDATE deliveries SET next_attempt_at=? WHERE id=?").run("2026-01-01T00:00:00.000Z", deliveryId);
      // claim but "crash" (don't process)
      const claimed = claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      expect(claimed?.id).toBe(deliveryId);
      expect(
        (db.prepare("SELECT status FROM deliveries WHERE id=?").get(deliveryId) as Record<string, unknown>).status,
      ).toBe("delivering");

      // before lease expiry: not claimable
      expect(claimNextDelivery(db, new Date("2026-01-01T00:00:10Z"))).toBeNull();
      // after lease expiry: recoverable
      const recovered = recoverStaleLeases(db, new Date("2026-01-01T00:01:00Z"));
      expect(recovered).toBe(1);
      const again = claimNextDelivery(db, new Date("2026-01-01T00:01:00Z"));
      expect(again?.id).toBe(deliveryId);
    } finally {
      srv.server.close();
    }
  });

  it("two workers never deliver the same attempt (atomic claim)", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({ status: 200, body: "ok" }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;

      const c1 = claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      const c2 = claimNextDelivery(db, new Date("2026-01-01T00:00:00Z"));
      expect(c1?.id).toBe(deliveryId);
      expect(c2).toBeNull();
    } finally {
      srv.server.close();
    }
  });

  it("enforces response body truncation to 2KB", async () => {
    const { orgId, appId } = seedOrg(db);
    const big = "x".repeat(5000);
    const srv = await startServer(() => ({ status: 500, body: big }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;
      claimNextDelivery(db, new Date());
      await processDelivery(deliveryId, {
        db,
        clock: { now: () => new Date() },
        allowPrivateNetworks: true,
        policy: { maxAttempts: 1, delaysMs: [1000], jitterRatio: 0 },
      });
      const attempt = db.prepare("SELECT response_body FROM attempts WHERE delivery_id=?").get(deliveryId) as Record<
        string,
        unknown
      >;
      expect(Buffer.byteLength(String(attempt["response_body"]), "utf8")).toBeLessThanOrEqual(2048);
    } finally {
      srv.server.close();
    }
  });

  it("does not follow redirects (treats 3xx as failure)", async () => {
    const { orgId, appId } = seedOrg(db);
    const srv = await startServer(() => ({
      status: 302,
      headers: { location: "http://127.0.0.1:1/private" },
      body: "",
    }));
    try {
      const _ep = insertEndpoint(db, orgId, appId, `${srv.url}/hook`);
      const msg = createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "a.b",
        payload: {},
      });
      const deliveryId = msg.deliveryIds[0]!;
      claimNextDelivery(db, new Date());
      await processDelivery(deliveryId, {
        db,
        clock: { now: () => new Date() },
        allowPrivateNetworks: true,
        policy: { maxAttempts: 1, delaysMs: [1000], jitterRatio: 0 },
      });
      const d = db.prepare("SELECT status, last_http_status FROM deliveries WHERE id=?").get(deliveryId) as Record<
        string,
        unknown
      >;
      expect(d.status).toBe("dead");
      expect(d.last_http_status).toBe(302);
      expect(srv.requests.length).toBe(1); // no follow
    } finally {
      srv.server.close();
    }
  });

  it("blocks DNS resolving to private IP at delivery time", async () => {
    const { orgId, appId } = seedOrg(db);
    // URL is public-looking but resolver returns private
    const _ep = insertEndpoint(db, orgId, appId, `https://example.com/hook`);
    const msg = createMessageAndDeliveriesSafe(db, {
      organizationId: orgId,
      applicationId: appId,
      eventType: "a.b",
      payload: {},
    });
    const deliveryId = msg.deliveryIds[0]!;
    claimNextDelivery(db, new Date());
    await processDelivery(deliveryId, {
      db,
      clock: { now: () => new Date() },
      allowPrivateNetworks: false,
      policy: { maxAttempts: 1, delaysMs: [1000], jitterRatio: 0 },
      lookup: async () => [{ address: "192.168.1.10", family: 4 }],
      sender: async () => {
        throw new Error("should not send");
      },
    });
    const d = db.prepare("SELECT status, last_error FROM deliveries WHERE id=?").get(deliveryId) as Record<
      string,
      unknown
    >;
    expect(d.status).toBe("dead");
    expect(String(d.last_error)).toMatch(/blocked/i);
  });
});
