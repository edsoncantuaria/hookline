import crypto from "node:crypto";
import type { Db } from "../db/database.js";
import { nowIso, transaction } from "../db/database.js";
import { createDelivery, MAX_PAYLOAD_BYTES } from "./delivery.js";
import { badRequest } from "./errors.js";
import { makeWebhookSecret } from "./webhook-signature.js";
import { isValidEventType } from "../domain/events.js";
import type { EndpointRow, MessageRow } from "./delivery.js";

export interface CreateMessageInput {
  organizationId: number;
  applicationId: number;
  eventType: string;
  payload: unknown;
  idempotencyKey?: string | null;
}

export interface CreatedMessage {
  messageId: number;
  uid: string;
  deliveryIds: number[];
  deduped: boolean;
}

function makeUid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("base64url")}`;
}

export function getApplicationByUid(db: Db, orgId: number, uid: string) {
  return db.prepare("SELECT * FROM applications WHERE organization_id=? AND uid=?").get(orgId, uid) as
    { id: number; organization_id: number; name: string; uid: string; created_at: string } | undefined;
}

export function getApplicationById(db: Db, orgId: number, id: number) {
  return db.prepare("SELECT * FROM applications WHERE organization_id=? AND id=?").get(orgId, id) as
    { id: number; organization_id: number; name: string; uid: string; created_at: string } | undefined;
}

export function createMessageAndDeliveries(db: Db, input: CreateMessageInput, now = new Date()): CreatedMessage {
  const eventType = input.eventType.trim();
  if (!isValidEventType(eventType)) throw badRequest("Invalid event type.");
  const payloadJson = JSON.stringify(input.payload ?? {});
  const payloadBytes = Buffer.byteLength(payloadJson, "utf8");
  if (payloadBytes > MAX_PAYLOAD_BYTES) {
    throw badRequest(`Payload exceeds ${MAX_PAYLOAD_BYTES} bytes.`);
  }

  const key = input.idempotencyKey?.trim() || null;
  const nowIsoStr = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  return transaction(db, () => {
    if (key) {
      // Expire old key if past window
      db.prepare("DELETE FROM idempotency_keys WHERE application_id=? AND key=? AND expires_at <= ?").run(
        input.applicationId,
        key,
        nowIsoStr,
      );
      const existing = db
        .prepare("SELECT message_id FROM idempotency_keys WHERE application_id=? AND key=?")
        .get(input.applicationId, key) as { message_id: number } | undefined;
      if (existing) {
        const msg = db.prepare("SELECT id, uid FROM messages WHERE id=?").get(existing.message_id) as
          { id: number; uid: string } | undefined;
        const deliveries = db
          .prepare("SELECT id FROM deliveries WHERE message_id=? ORDER BY id")
          .all(existing.message_id) as Array<{ id: number }>;
        if (msg) {
          return { messageId: msg.id, uid: msg.uid, deliveryIds: deliveries.map((d) => d.id), deduped: true };
        }
      }
    }

    const uid = makeUid("msg");
    let messageId: number;
    try {
      const res = db
        .prepare(
          `INSERT INTO messages (organization_id, application_id, uid, event_type, payload_json, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(input.organizationId, input.applicationId, uid, eventType, payloadJson, key, nowIsoStr);
      messageId = Number(res.lastInsertRowid);
    } catch (err) {
      // Race: unique constraint on idempotency_keys insert below or concurrent insert.
      if (key) {
        const existing = db
          .prepare("SELECT message_id FROM idempotency_keys WHERE application_id=? AND key=?")
          .get(input.applicationId, key) as { message_id: number } | undefined;
        if (existing) {
          const msg = db.prepare("SELECT id, uid FROM messages WHERE id=?").get(existing.message_id) as
            { id: number; uid: string } | undefined;
          const deliveries = db
            .prepare("SELECT id FROM deliveries WHERE message_id=? ORDER BY id")
            .all(existing.message_id) as Array<{ id: number }>;
          if (msg) return { messageId: msg.id, uid: msg.uid, deliveryIds: deliveries.map((d) => d.id), deduped: true };
        }
      }
      throw err;
    }

    if (key) {
      try {
        db.prepare(
          "INSERT INTO idempotency_keys (application_id, key, message_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        ).run(input.applicationId, key, messageId, nowIsoStr, expiresAt);
      } catch {
        // Another concurrent request won the idempotency race.
        const winner = db
          .prepare("SELECT message_id FROM idempotency_keys WHERE application_id=? AND key=?")
          .get(input.applicationId, key) as { message_id: number } | undefined;
        if (winner && winner.message_id !== messageId) {
          // rollback this transaction's message by throwing; outer layer? we're in transaction.
          throw new IdempotencyConflictError(winner.message_id);
        }
      }
    }

    const endpoints = db
      .prepare(
        `SELECT id, event_types_json FROM endpoints WHERE organization_id=? AND (application_id=? OR application_id IS NULL) AND status IN ('active','paused')`,
      )
      .all(input.organizationId, input.applicationId) as Array<{ id: number; event_types_json: string }>;

    const deliveryIds: number[] = [];
    for (const ep of endpoints) {
      let types: string[] = ["*"];
      try {
        types = JSON.parse(ep.event_types_json) as string[];
      } catch {
        types = ["*"];
      }
      if (!types.includes("*") && !types.includes(eventType)) continue;
      const id = createDelivery(db, { organizationId: input.organizationId, messageId, endpointId: ep.id, now });
      deliveryIds.push(id);
    }

    return { messageId, uid, deliveryIds, deduped: false };
  });
}

export class IdempotencyConflictError extends Error {
  winnerMessageId: number;
  constructor(winnerMessageId: number) {
    super("idempotency conflict");
    this.winnerMessageId = winnerMessageId;
  }
}

export function createMessageAndDeliveriesSafe(db: Db, input: CreateMessageInput, now = new Date()): CreatedMessage {
  try {
    return createMessageAndDeliveries(db, input, now);
  } catch (err) {
    if (err instanceof IdempotencyConflictError) {
      const msg = db.prepare("SELECT id, uid FROM messages WHERE id=?").get(err.winnerMessageId) as
        { id: number; uid: string } | undefined;
      const deliveries = db
        .prepare("SELECT id FROM deliveries WHERE message_id=? ORDER BY id")
        .all(err.winnerMessageId) as Array<{ id: number }>;
      if (msg) return { messageId: msg.id, uid: msg.uid, deliveryIds: deliveries.map((d) => d.id), deduped: true };
    }
    throw err;
  }
}

export function createEndpoint(
  db: Db,
  params: {
    organizationId: number;
    applicationId?: number | null;
    description: string;
    url: string;
    eventTypes: string[];
    connectorType?: string | null;
    connectorConfig?: unknown;
  },
): { id: number; uid: string; secret: string } {
  const uid = makeUid("ep");
  const secret = makeWebhookSecret();
  const now = nowIso();
  const res = db
    .prepare(
      `INSERT INTO endpoints (organization_id, application_id, uid, description, url, secret, status, connector_type, connector_config_json, event_types_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    )
    .run(
      params.organizationId,
      params.applicationId ?? null,
      uid,
      params.description,
      params.url,
      secret,
      params.connectorType ?? null,
      JSON.stringify(params.connectorConfig ?? {}),
      JSON.stringify(params.eventTypes.length > 0 ? params.eventTypes : ["*"]),
      now,
      now,
    );
  return { id: Number(res.lastInsertRowid), uid, secret };
}

export function endpointBelongsToOrg(db: Db, orgId: number, endpointUid: string) {
  const row = db.prepare("SELECT * FROM endpoints WHERE organization_id=? AND uid=?").get(orgId, endpointUid) as
    EndpointRow | undefined;
  return row ?? null;
}

export function messageBelongsToOrg(db: Db, orgId: number, messageUid: string) {
  return db.prepare("SELECT * FROM messages WHERE organization_id=? AND uid=?").get(orgId, messageUid) as
    MessageRow | undefined;
}
