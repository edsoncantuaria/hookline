import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashToken } from "../lib/auth.js";
import { badRequest, notFound, unauthorized, forbidden } from "../lib/errors.js";
import { createMessageAndDeliveriesSafe, createEndpoint, endpointBelongsToOrg, messageBelongsToOrg } from "../lib/service.js";
import { replayDelivery, recoverDeliveriesSince } from "../lib/delivery.js";
import { resolveAndValidateUrl } from "../lib/ssrf.js";
import { listConnectors, validateConnectorConfig } from "../connectors/index.js";

interface ApiKeyRow {
  id: number;
  organization_id: number;
  name: string;
  prefix: string;
  scopes: string;
  revoked_at: string | null;
}

function parseScopes(json: string): string[] {
  try { const v = JSON.parse(json); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}

function requireApiKey(app: FastifyInstance, req: FastifyRequest, neededScope?: string): ApiKeyRow {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) throw unauthorized("Missing Bearer token.");
  const token = auth.slice("Bearer ".length).trim();
  if (!token) throw unauthorized("Missing Bearer token.");
  const keyHash = hashToken(token);
  const row = app.deps.db.prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(keyHash) as ApiKeyRow | undefined;
  if (!row || row.revoked_at) throw unauthorized("Invalid API key.");
  if (neededScope) {
    const scopes = parseScopes(row.scopes);
    if (!scopes.includes(neededScope) && !scopes.includes("*")) throw forbidden("Missing scope: " + neededScope);
  }
  // update last_used_at (best effort)
  app.deps.db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  return row;
}

const messageSchema = z.object({
  application_id: z.string().min(1).optional(),
  application_uid: z.string().min(1).optional(),
  event_type: z.string().min(1).max(128),
  payload: z.unknown().default({}),
});

const endpointSchema = z.object({
  application_uid: z.string().min(1).optional().nullable(),
  description: z.string().max(200).default(""),
  url: z.string().url(),
  event_types: z.array(z.string().min(1).max(128)).default(["*"]),
  connector_type: z.string().min(1).optional().nullable(),
  connector_config: z.unknown().optional(),
});

export function registerV1Routes(app: FastifyInstance): void {
  const db = app.deps.db;

  const ingestLimit = {
    config: { rateLimit: { max: app.deps.config.rateLimitIngestPerMinute, timeWindow: "1 minute" } },
  };

  app.post("/v1/messages", ingestLimit, async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = messageSchema.parse(req.body);
    const appUid = body.application_uid ?? body.application_id;
    if (!appUid) throw badRequest("application_uid is required.");
    const application = db.prepare("SELECT * FROM applications WHERE organization_id=? AND uid=?").get(key.organization_id, appUid) as { id: number } | undefined;
    if (!application) throw notFound("Application not found.");

    const idem = req.headers["idempotency-key"];
    const idempotencyKey = typeof idem === "string" ? idem.slice(0, 200) : undefined;

    const result = createMessageAndDeliveriesSafe(db, {
      organizationId: key.organization_id,
      applicationId: application.id,
      eventType: body.event_type,
      payload: body.payload,
      idempotencyKey: idempotencyKey ?? null,
    });

    return reply.status(result.deduped ? 200 : 201).send({
      id: result.uid,
      event_type: body.event_type,
      deduped: result.deduped,
      delivery_ids: result.deliveryIds,
    });
  });

  app.get("/v1/messages", async (req) => {
    const key = requireApiKey(app, req, "read");
    const rows = db.prepare(
      `SELECT uid, event_type, idempotency_key, created_at FROM messages WHERE organization_id=? ORDER BY id DESC LIMIT 100`,
    ).all(key.organization_id) as Array<Record<string, unknown>>;
    return { data: rows.map((r) => ({ id: r.uid, event_type: r.event_type, idempotency_key: r.idempotency_key ?? null, created_at: r.created_at })) };
  });

  app.get("/v1/messages/:uid", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const msg = db.prepare("SELECT * FROM messages WHERE organization_id=? AND uid=?").get(key.organization_id, uid) as Record<string, unknown> | undefined;
    if (!msg) throw notFound("Message not found.");
    const deliveries = db.prepare(
      `SELECT d.id, d.status, d.attempt_count, d.max_attempts, d.next_attempt_at, d.last_http_status, d.last_error, d.last_latency_ms, d.created_at, d.updated_at, e.uid as endpoint_uid, e.url as endpoint_url
       FROM deliveries d JOIN endpoints e ON e.id = d.endpoint_id WHERE d.message_id=? ORDER BY d.id ASC`,
    ).all(msg["id"] as number) as Array<Record<string, unknown>>;
    return {
      id: msg.uid,
      event_type: msg.event_type,
      payload: JSON.parse(String(msg.payload_json)),
      idempotency_key: msg.idempotency_key ?? null,
      created_at: msg.created_at,
      deliveries: deliveries.map((d) => ({
        id: d.id,
        endpoint_uid: d.endpoint_uid,
        endpoint_url: d.endpoint_url,
        status: d.status,
        attempt_count: d.attempt_count,
        max_attempts: d.max_attempts,
        next_attempt_at: d.next_attempt_at,
        last_http_status: d.last_http_status,
        last_error: d.last_error,
        last_latency_ms: d.last_latency_ms,
        created_at: d.created_at,
        updated_at: d.updated_at,
      })),
    };
  });

  app.get("/v1/messages/:uid/attempts", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const msg = messageBelongsToOrg(db, key.organization_id, uid);
    if (!msg) throw notFound("Message not found.");
    const rows = db.prepare(
      `SELECT a.*, d.id as delivery_id, e.uid as endpoint_uid
       FROM attempts a
       JOIN deliveries d ON d.id = a.delivery_id
       JOIN endpoints e ON e.id = d.endpoint_id
       WHERE d.message_id=? ORDER BY a.id ASC`,
    ).all(msg.id) as Array<Record<string, unknown>>;
    return { data: rows.map((a) => ({
      id: a.id,
      delivery_id: a.delivery_id,
      endpoint_uid: a.endpoint_uid,
      attempt_number: a.attempt_number,
      status: a.status,
      http_status: a.http_status,
      latency_ms: a.latency_ms,
      response_body: a.response_body,
      error: a.error,
      created_at: a.created_at,
    })) };
  });

  app.get("/v1/endpoints", async (req) => {
    const key = requireApiKey(app, req, "read");
    const rows = db.prepare(
      `SELECT uid, description, url, status, disabled_reason, consecutive_failures, event_types_json, connector_type, created_at, updated_at
       FROM endpoints WHERE organization_id=? ORDER BY id DESC`,
    ).all(key.organization_id) as Array<Record<string, unknown>>;
    return { data: rows.map((r) => ({
      id: r.uid,
      description: r.description,
      url: r.url,
      status: r.status,
      disabled_reason: r.disabled_reason ?? null,
      consecutive_failures: r.consecutive_failures,
      event_types: JSON.parse(String(r.event_types_json)),
      connector_type: r.connector_type ?? null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    })) };
  });

  app.post("/v1/endpoints", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = endpointSchema.parse(req.body);
    await resolveAndValidateUrl(body.url, { allowPrivateNetworks: app.deps.config.allowPrivateNetworks, allowHttp: app.deps.config.allowPrivateNetworks });

    let applicationId: number | null = null;
    if (body.application_uid) {
      const appRow = db.prepare("SELECT id FROM applications WHERE organization_id=? AND uid=?").get(key.organization_id, body.application_uid) as { id: number } | undefined;
      if (!appRow) throw notFound("Application not found.");
      applicationId = appRow.id;
    }

    if (body.connector_type) {
      if (!listConnectors().find((c) => c.type === body.connector_type)) throw badRequest("Unknown connector type.");
      if (body.connector_config !== undefined) validateConnectorConfig(body.connector_type, body.connector_config);
    }

    const created = createEndpoint(db, {
      organizationId: key.organization_id,
      applicationId,
      description: body.description,
      url: body.url,
      eventTypes: body.event_types,
      connectorType: body.connector_type ?? null,
      connectorConfig: body.connector_config ?? {},
    });

    return reply.status(201).send({ id: created.uid, secret: created.secret, url: body.url });
  });

  app.get("/v1/endpoints/:uid", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const ep = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!ep) throw notFound("Endpoint not found.");
    return {
      id: ep.uid,
      description: ep.description,
      url: ep.url,
      status: ep.status,
      disabled_reason: ep.disabled_reason ?? null,
      consecutive_failures: ep.consecutive_failures,
      event_types: JSON.parse(ep.event_types_json),
      connector_type: ep.connector_type ?? null,
      created_at: ep.created_at,
      updated_at: ep.updated_at,
    };
  });

  app.patch("/v1/endpoints/:uid", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const { uid } = req.params as { uid: string };
    const ep = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!ep) throw notFound("Endpoint not found.");
    const body = z.object({
      description: z.string().max(200).optional(),
      status: z.enum(["active", "paused"]).optional(),
      url: z.string().url().optional(),
      event_types: z.array(z.string().min(1).max(128)).optional(),
    }).parse(req.body);

    if (body.url) {
      await resolveAndValidateUrl(body.url, { allowPrivateNetworks: app.deps.config.allowPrivateNetworks, allowHttp: app.deps.config.allowPrivateNetworks });
    }
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE endpoints SET description=COALESCE(?, description), status=COALESCE(?, status), url=COALESCE(?, url), event_types_json=COALESCE(?, event_types_json), updated_at=? WHERE id=?`,
    ).run(body.description ?? null, body.status ?? null, body.url ?? null, body.event_types ? JSON.stringify(body.event_types) : null, now, ep.id);
    const updated = endpointBelongsToOrg(db, key.organization_id, uid);
    return { id: updated!.uid, status: updated!.status };
  });

  app.delete("/v1/endpoints/:uid", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const { uid } = req.params as { uid: string };
    const ep = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!ep) throw notFound("Endpoint not found.");
    db.prepare("UPDATE endpoints SET status='disabled', disabled_reason='deleted', disabled_at=?, updated_at=? WHERE id=?")
      .run(new Date().toISOString(), new Date().toISOString(), ep.id);
    return reply.status(204).send();
  });

  app.post("/v1/deliveries/:id/replay", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const { id } = req.params as { id: string };
    const deliveryId = Number(id);
    const row = db.prepare("SELECT id, organization_id FROM deliveries WHERE id=?").get(deliveryId) as { id: number; organization_id: number } | undefined;
    if (!row || row.organization_id !== key.organization_id) throw notFound("Delivery not found.");
    replayDelivery(db, deliveryId, new Date());
    return { ok: true, id: deliveryId, status: "pending" };
  });

  app.post("/v1/recover", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const body = z.object({ since: z.string().min(1) }).parse(req.body);
    const since = new Date(body.since);
    if (Number.isNaN(since.getTime())) throw badRequest("Invalid since date.");
    const count = recoverDeliveriesSince(db, key.organization_id, since.toISOString(), new Date());
    return { ok: true, recovered: count };
  });

  app.get("/v1/applications", async (req) => {
    const key = requireApiKey(app, req, "read");
    const rows = db.prepare("SELECT uid, name, created_at FROM applications WHERE organization_id=? ORDER BY id DESC").all(key.organization_id) as Array<Record<string, unknown>>;
    return { data: rows.map((r) => ({ id: r.uid, name: r.name, created_at: r.created_at })) };
  });

  app.post("/v1/applications", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = z.object({ name: z.string().min(1).max(120) }).parse(req.body);
    const uid = `app_${cryptoRandom()}`;
    const now = new Date().toISOString();
    db.prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, ?, ?, ?)").run(key.organization_id, body.name.trim(), uid, now);
    return reply.status(201).send({ id: uid, name: body.name.trim() });
  });

  // Connector catalog (public to authenticated key)
  app.get("/v1/connectors", async (req) => {
    requireApiKey(app, req, "read");
    return { data: listConnectors() };
  });
}

function cryptoRandom(): string {
  return crypto.randomBytes(10).toString("base64url");
}
