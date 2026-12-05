import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireAuth } from "../lib/session.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { createEndpoint, createMessageAndDeliveriesSafe } from "../lib/service.js";
import { replayDelivery, recoverDeliveriesSince } from "../lib/delivery.js";
import { resolveAndValidateUrl } from "../lib/ssrf.js";
import { createToken, hashToken, normalizeEmail, isValidEmail, validatePassword, hashPassword } from "../lib/auth.js";
import { nowIso, transaction } from "../db/database.js";
import { listConnectors, validateConnectorConfig, dryRunConnector } from "../connectors/index.js";

function getOrgForUser(db: FastifyInstance["deps"]["db"], userId: number) {
  return db
    .prepare(
      `SELECT m.role, m.organization_id, o.name as organization_name, o.slug as organization_slug
     FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=? ORDER BY m.id ASC LIMIT 1`,
    )
    .get(userId) as
    { role: string; organization_id: number; organization_name: string; organization_slug: string } | undefined;
}

function requireOrg(app: FastifyInstance, req: FastifyRequest) {
  const session = requireAuth(app.deps.db, req);
  const org = getOrgForUser(app.deps.db, session.userId);
  if (!org) throw forbidden("No organization.");
  return { session, org };
}

export function registerPanelRoutes(app: FastifyInstance): void {
  const db = app.deps.db;

  app.get("/api/panel/overview", async (req) => {
    const { org } = requireOrg(app, req);
    const orgId = org.organization_id;
    const total = (
      db.prepare("SELECT COUNT(*) as n FROM deliveries WHERE organization_id=?").get(orgId) as { n: number }
    ).n;
    const succeeded = (
      db.prepare("SELECT COUNT(*) as n FROM deliveries WHERE organization_id=? AND status='succeeded'").get(orgId) as {
        n: number;
      }
    ).n;
    const failed = (
      db
        .prepare("SELECT COUNT(*) as n FROM deliveries WHERE organization_id=? AND status IN ('failed','dead')")
        .get(orgId) as { n: number }
    ).n;
    const retrying = (
      db
        .prepare(
          "SELECT COUNT(*) as n FROM deliveries WHERE organization_id=? AND status IN ('retrying','pending','delivering')",
        )
        .get(orgId) as { n: number }
    ).n;
    const endpoints = (
      db.prepare("SELECT COUNT(*) as n FROM endpoints WHERE organization_id=?").get(orgId) as { n: number }
    ).n;
    const lat = db
      .prepare(
        "SELECT last_latency_ms FROM deliveries WHERE organization_id=? AND status='succeeded' AND last_latency_ms IS NOT NULL ORDER BY updated_at DESC LIMIT 200",
      )
      .all(orgId) as Array<{ last_latency_ms: number }>;
    const latencies = lat.map((r) => r.last_latency_ms).sort((a, b) => a - b);
    const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : null;
    const p95 = latencies.length ? latencies[Math.floor(latencies.length * 0.95)] : null;
    return { total, succeeded, failed, retrying, endpoints, latencyP50Ms: p50, latencyP95Ms: p95 };
  });

  app.get("/api/panel/deliveries", async (req) => {
    const { org } = requireOrg(app, req);
    const q = req.query as { status?: string; event?: string };
    const params: Array<string | number> = [org.organization_id];
    let where = "WHERE d.organization_id=?";
    if (q.status) {
      where += " AND d.status=?";
      params.push(q.status);
    }
    if (q.event) {
      where += " AND m.event_type LIKE ?";
      params.push(`%${q.event}%`);
    }
    const rows = db
      .prepare(
        `SELECT d.id, d.status, d.attempt_count, d.max_attempts, d.next_attempt_at, d.last_attempt_at, d.last_http_status, d.last_error, d.last_latency_ms, d.created_at, d.updated_at,
              m.uid as message_uid, m.event_type, m.payload_json, m.created_at as message_created_at,
              e.uid as endpoint_uid, e.url as endpoint_url, e.description as endpoint_description, e.connector_type
       FROM deliveries d
       JOIN messages m ON m.id=d.message_id
       JOIN endpoints e ON e.id=d.endpoint_id
       ${where}
       ORDER BY d.id DESC LIMIT 200`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    return {
      data: rows.map((r) => ({
        id: r.id,
        status: r.status,
        attemptCount: r.attempt_count,
        maxAttempts: r.max_attempts,
        nextAttemptAt: r.next_attempt_at,
        lastAttemptAt: r.last_attempt_at,
        lastHttpStatus: r.last_http_status,
        lastError: r.last_error,
        lastLatencyMs: r.last_latency_ms,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        message: {
          uid: r.message_uid,
          eventType: r.event_type,
          payload: JSON.parse(String(r.payload_json)),
          createdAt: r.message_created_at,
        },
        endpoint: {
          uid: r.endpoint_uid,
          url: r.endpoint_url,
          description: r.endpoint_description,
          connectorType: r.connector_type ?? null,
        },
      })),
    };
  });

  app.get("/api/panel/deliveries/:id", async (req) => {
    const { org } = requireOrg(app, req);
    const id = Number((req.params as { id: string }).id);
    const d = db
      .prepare(
        `SELECT d.*, m.uid as message_uid, m.event_type, m.payload_json, m.created_at as message_created_at, m.idempotency_key,
              e.uid as endpoint_uid, e.url as endpoint_url, e.description as endpoint_description, e.connector_type, e.secret
       FROM deliveries d JOIN messages m ON m.id=d.message_id JOIN endpoints e ON e.id=d.endpoint_id
       WHERE d.id=? AND d.organization_id=?`,
      )
      .get(id, org.organization_id) as Record<string, unknown> | undefined;
    if (!d) throw notFound("Delivery not found.");
    const attempts = db
      .prepare(
        `SELECT id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at
       FROM attempts WHERE delivery_id=? ORDER BY id ASC`,
      )
      .all(id) as Array<Record<string, unknown>>;
    return {
      id: d.id,
      status: d.status,
      attemptCount: d.attempt_count,
      maxAttempts: d.max_attempts,
      nextAttemptAt: d.next_attempt_at,
      lastAttemptAt: d.last_attempt_at,
      lastHttpStatus: d.last_http_status,
      lastError: d.last_error,
      lastLatencyMs: d.last_latency_ms,
      createdAt: d.created_at,
      updatedAt: d.updated_at,
      message: {
        uid: d.message_uid,
        eventType: d.event_type,
        payload: JSON.parse(String(d.payload_json)),
        idempotencyKey: d.idempotency_key ?? null,
        createdAt: d.message_created_at,
      },
      endpoint: {
        uid: d.endpoint_uid,
        url: d.endpoint_url,
        description: d.endpoint_description,
        connectorType: d.connector_type ?? null,
      },
      attempts: attempts.map((a) => ({
        id: a.id,
        attemptNumber: a.attempt_number,
        status: a.status,
        httpStatus: a.http_status,
        latencyMs: a.latency_ms,
        responseBody: a.response_body,
        error: a.error,
        requestHeaders: JSON.parse(String(a.request_headers_json || "{}")),
        requestBody: a.request_body,
        createdAt: a.created_at,
      })),
    };
  });

  app.post("/api/panel/deliveries/:id/replay", async (req) => {
    const { org } = requireOrg(app, req);
    const id = Number((req.params as { id: string }).id);
    const row = db
      .prepare("SELECT id FROM deliveries WHERE id=? AND organization_id=?")
      .get(id, org.organization_id) as { id: number } | undefined;
    if (!row) throw notFound("Delivery not found.");
    replayDelivery(db, id, new Date());
    return { ok: true };
  });

  app.post("/api/panel/recover", async (req) => {
    const { org } = requireOrg(app, req);
    const body = z.object({ since: z.string().min(1) }).parse(req.body);
    const since = new Date(body.since);
    if (Number.isNaN(since.getTime())) throw badRequest("Invalid date.");
    const count = recoverDeliveriesSince(db, org.organization_id, since.toISOString(), new Date());
    return { ok: true, recovered: count };
  });

  app.get("/api/panel/endpoints", async (req) => {
    const { org } = requireOrg(app, req);
    const rows = db
      .prepare(
        `SELECT uid, description, url, status, disabled_reason, consecutive_failures, event_types_json, connector_type, connector_config_json, application_id, created_at, updated_at
       FROM endpoints WHERE organization_id=? ORDER BY id DESC`,
      )
      .all(org.organization_id) as Array<Record<string, unknown>>;
    return {
      data: rows.map((r) => ({
        uid: r.uid,
        description: r.description,
        url: r.url,
        status: r.status,
        disabledReason: r.disabled_reason ?? null,
        consecutiveFailures: r.consecutive_failures,
        eventTypes: JSON.parse(String(r.event_types_json)),
        connectorType: r.connector_type ?? null,
        connectorConfig: JSON.parse(String(r.connector_config_json || "{}")),
        applicationId: r.application_id ?? null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    };
  });

  app.post("/api/panel/endpoints", async (req, reply) => {
    const { org } = requireOrg(app, req);
    const body = z
      .object({
        description: z.string().max(200).default(""),
        url: z.string().url(),
        eventTypes: z.array(z.string().min(1).max(128)).default(["*"]),
        applicationUid: z.string().optional().nullable(),
        connectorType: z.string().optional().nullable(),
        connectorConfig: z.unknown().optional(),
      })
      .parse(req.body);
    await resolveAndValidateUrl(body.url, {
      allowPrivateNetworks: app.deps.config.allowPrivateNetworks,
      allowHttp: app.deps.config.allowPrivateNetworks,
    });
    let applicationId: number | null = null;
    if (body.applicationUid) {
      const a = db
        .prepare("SELECT id FROM applications WHERE organization_id=? AND uid=?")
        .get(org.organization_id, body.applicationUid) as { id: number } | undefined;
      if (!a) throw notFound("Application not found.");
      applicationId = a.id;
    }
    if (body.connectorType) {
      if (!listConnectors().find((c) => c.type === body.connectorType)) throw badRequest("Unknown connector type.");
      if (body.connectorConfig !== undefined) validateConnectorConfig(body.connectorType, body.connectorConfig);
    }
    const created = createEndpoint(db, {
      organizationId: org.organization_id,
      applicationId,
      description: body.description,
      url: body.url,
      eventTypes: body.eventTypes,
      connectorType: body.connectorType ?? null,
      connectorConfig: body.connectorConfig ?? {},
    });
    return reply.status(201).send({ uid: created.uid, secret: created.secret });
  });

  app.patch("/api/panel/endpoints/:uid", async (req) => {
    const { org } = requireOrg(app, req);
    const uid = (req.params as { uid: string }).uid;
    const ep = db.prepare("SELECT * FROM endpoints WHERE organization_id=? AND uid=?").get(org.organization_id, uid) as
      { id: number } | undefined;
    if (!ep) throw notFound("Endpoint not found.");
    const body = z
      .object({ status: z.enum(["active", "paused"]).optional(), description: z.string().max(200).optional() })
      .parse(req.body);
    const now = nowIso();
    db.prepare(
      "UPDATE endpoints SET status=COALESCE(?, status), description=COALESCE(?, description), updated_at=? WHERE id=?",
    ).run(body.status ?? null, body.description ?? null, now, ep.id);
    return { ok: true };
  });

  app.get("/api/panel/applications", async (req) => {
    const { org } = requireOrg(app, req);
    const rows = db
      .prepare("SELECT uid, name, created_at FROM applications WHERE organization_id=? ORDER BY id DESC")
      .all(org.organization_id) as Array<Record<string, unknown>>;
    return { data: rows };
  });

  app.post("/api/panel/applications", async (req, reply) => {
    const { org } = requireOrg(app, req);
    const body = z.object({ name: z.string().min(1).max(120) }).parse(req.body);
    const uid = `app_${createToken(8)}`;
    const now = nowIso();
    db.prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, ?, ?, ?)").run(
      org.organization_id,
      body.name.trim(),
      uid,
      now,
    );
    return reply.status(201).send({ uid, name: body.name.trim() });
  });

  app.get("/api/panel/keys", async (req) => {
    const { org } = requireOrg(app, req);
    const rows = db
      .prepare(
        "SELECT id, name, prefix, scopes, revoked_at, created_at, last_used_at FROM api_keys WHERE organization_id=? ORDER BY id DESC",
      )
      .all(org.organization_id) as Array<Record<string, unknown>>;
    return {
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        prefix: r.prefix,
        scopes: JSON.parse(String(r.scopes)),
        revokedAt: r.revoked_at ?? null,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at ?? null,
      })),
    };
  });

  app.post("/api/panel/keys", async (req, reply) => {
    const { org } = requireOrg(app, req);
    const body = z
      .object({
        name: z.string().min(1).max(120),
        scopes: z.array(z.enum(["ingest", "read", "*"])).default(["ingest", "read"]),
      })
      .parse(req.body);
    const raw = `hk_${createToken(24)}`;
    const prefix = raw.slice(0, 10);
    const keyHash = hashToken(raw);
    const now = nowIso();
    const res = db
      .prepare(
        "INSERT INTO api_keys (organization_id, name, prefix, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(org.organization_id, body.name.trim(), prefix, keyHash, JSON.stringify(body.scopes), now);
    return reply
      .status(201)
      .send({ id: Number(res.lastInsertRowid), name: body.name.trim(), prefix, token: raw, scopes: body.scopes });
  });

  app.post("/api/panel/keys/:id/revoke", async (req) => {
    const { org } = requireOrg(app, req);
    const id = Number((req.params as { id: string }).id);
    const row = db.prepare("SELECT id FROM api_keys WHERE id=? AND organization_id=?").get(id, org.organization_id) as
      { id: number } | undefined;
    if (!row) throw notFound("Key not found.");
    db.prepare("UPDATE api_keys SET revoked_at=? WHERE id=?").run(nowIso(), id);
    return { ok: true };
  });

  app.get("/api/panel/members", async (req) => {
    const { org } = requireOrg(app, req);
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, m.role, m.created_at FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=? ORDER BY m.id ASC`,
      )
      .all(org.organization_id) as Array<Record<string, unknown>>;
    return {
      data: rows.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, createdAt: r.created_at })),
    };
  });

  app.post("/api/panel/members", async (req, reply) => {
    const { org } = requireOrg(app, req);
    if (org.role !== "owner") throw forbidden("Only owners can add members.");
    const body = z
      .object({
        name: z.string().min(2).max(80),
        email: z.string().email(),
        password: z.string().min(8).max(200),
        role: z.enum(["owner", "dev"]).default("dev"),
      })
      .parse(req.body);
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) throw badRequest("Invalid email.");
    const pwErr = validatePassword(body.password);
    if (pwErr) throw badRequest(pwErr);
    const existing = db.prepare("SELECT id FROM users WHERE email=?").get(email) as { id: number } | undefined;
    const now = nowIso();
    const userId = transaction(db, () => {
      let uid: number;
      if (existing) {
        uid = existing.id;
      } else {
        const res = db
          .prepare("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
          .run(body.name.trim(), email, hashPassword(body.password), now);
        uid = Number(res.lastInsertRowid);
      }
      const mem = db
        .prepare("SELECT id FROM memberships WHERE organization_id=? AND user_id=?")
        .get(org.organization_id, uid) as { id: number } | undefined;
      if (mem) throw badRequest("User is already a member.");
      db.prepare("INSERT INTO memberships (organization_id, user_id, role, created_at) VALUES (?, ?, ?, ?)").run(
        org.organization_id,
        uid,
        body.role,
        now,
      );
      return uid;
    });
    return reply.status(201).send({ id: userId, email, role: body.role });
  });

  app.get("/api/panel/connectors", async (req) => {
    requireOrg(app, req);
    return { data: listConnectors() };
  });

  app.post("/api/panel/connectors/dry-run", async (req) => {
    requireOrg(app, req);
    const body = z
      .object({
        type: z.string(),
        input: z.unknown(),
        config: z.unknown().optional(),
        destinationUrl: z.string().url().optional(),
      })
      .parse(req.body);
    const result = dryRunConnector(body.type, body.input, body.config ?? {}, {
      dryRun: true,
      now: new Date(),
      destinationUrl: body.destinationUrl ?? "https://example.test/sink",
    });
    return result;
  });

  app.post("/api/panel/test-event", async (req, reply) => {
    const { org } = requireOrg(app, req);
    const body = z
      .object({
        applicationUid: z.string().min(1),
        eventType: z.string().min(1).max(128),
        payload: z.unknown().default({}),
      })
      .parse(req.body);
    const application = db
      .prepare("SELECT id FROM applications WHERE organization_id=? AND uid=?")
      .get(org.organization_id, body.applicationUid) as { id: number } | undefined;
    if (!application) throw notFound("Application not found.");
    const result = createMessageAndDeliveriesSafe(db, {
      organizationId: org.organization_id,
      applicationId: application.id,
      eventType: body.eventType,
      payload: body.payload,
      idempotencyKey: null,
    });
    return reply.status(201).send({ messageUid: result.uid, deliveryIds: result.deliveryIds });
  });
}
