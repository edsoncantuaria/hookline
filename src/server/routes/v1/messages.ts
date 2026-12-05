import type { FastifyInstance } from "fastify";
import { badRequest, notFound } from "../../lib/errors.js";
import { createMessageAndDeliveriesSafe, messageBelongsToOrg } from "../../lib/service.js";
import { requireApiKey } from "./auth.js";
import { messageSchema } from "./schemas.js";

export function registerMessageRoutes(app: FastifyInstance): void {
  const db = app.deps.db;
  const ingestLimit = {
    config: { rateLimit: { max: app.deps.config.rateLimitIngestPerMinute, timeWindow: "1 minute" } },
  };

  app.post("/v1/messages", ingestLimit, async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = messageSchema.parse(req.body);
    const appUid = body.application_uid ?? body.application_id;
    if (!appUid) throw badRequest("application_uid is required.");
    const application = db
      .prepare("SELECT id FROM applications WHERE organization_id=? AND uid=?")
      .get(key.organization_id, appUid) as { id: number } | undefined;
    if (!application) throw notFound("Application not found.");

    const header = req.headers["idempotency-key"];
    const idempotencyKey = typeof header === "string" ? header.slice(0, 200) : null;
    const result = createMessageAndDeliveriesSafe(db, {
      organizationId: key.organization_id,
      applicationId: application.id,
      eventType: body.event_type,
      payload: body.payload,
      idempotencyKey,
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
    const rows = db
      .prepare(
        "SELECT uid, event_type, idempotency_key, created_at FROM messages WHERE organization_id=? ORDER BY id DESC LIMIT 100",
      )
      .all(key.organization_id) as Array<Record<string, unknown>>;
    return {
      data: rows.map((row) => ({
        id: row.uid,
        event_type: row.event_type,
        idempotency_key: row.idempotency_key ?? null,
        created_at: row.created_at,
      })),
    };
  });

  app.get("/v1/messages/:uid", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const message = db
      .prepare("SELECT * FROM messages WHERE organization_id=? AND uid=?")
      .get(key.organization_id, uid) as Record<string, unknown> | undefined;
    if (!message) throw notFound("Message not found.");
    return { ...serializeMessage(message), deliveries: listMessageDeliveries(db, message["id"] as number) };
  });

  app.get("/v1/messages/:uid/attempts", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const message = messageBelongsToOrg(db, key.organization_id, uid);
    if (!message) throw notFound("Message not found.");
    const rows = db
      .prepare(
        `SELECT a.*, d.id as delivery_id, e.uid as endpoint_uid
         FROM attempts a
         JOIN deliveries d ON d.id = a.delivery_id
         JOIN endpoints e ON e.id = d.endpoint_id
         WHERE d.message_id=? ORDER BY a.id ASC`,
      )
      .all(message.id) as Array<Record<string, unknown>>;
    return {
      data: rows.map((row) => ({
        id: row.id,
        delivery_id: row.delivery_id,
        endpoint_uid: row.endpoint_uid,
        attempt_number: row.attempt_number,
        status: row.status,
        http_status: row.http_status,
        latency_ms: row.latency_ms,
        response_body: row.response_body,
        error: row.error,
        created_at: row.created_at,
      })),
    };
  });
}

function serializeMessage(message: Record<string, unknown>) {
  return {
    id: message.uid,
    event_type: message.event_type,
    payload: JSON.parse(String(message.payload_json)),
    idempotency_key: message.idempotency_key ?? null,
    created_at: message.created_at,
  };
}

function listMessageDeliveries(db: FastifyInstance["deps"]["db"], messageId: number) {
  const rows = db
    .prepare(
      `SELECT d.id, d.status, d.attempt_count, d.max_attempts, d.next_attempt_at, d.last_http_status, d.last_error,
              d.last_latency_ms, d.created_at, d.updated_at, e.uid as endpoint_uid, e.url as endpoint_url
       FROM deliveries d JOIN endpoints e ON e.id = d.endpoint_id WHERE d.message_id=? ORDER BY d.id ASC`,
    )
    .all(messageId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: row.id,
    endpoint_uid: row.endpoint_uid,
    endpoint_url: row.endpoint_url,
    status: row.status,
    attempt_count: row.attempt_count,
    max_attempts: row.max_attempts,
    next_attempt_at: row.next_attempt_at,
    last_http_status: row.last_http_status,
    last_error: row.last_error,
    last_latency_ms: row.last_latency_ms,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}
