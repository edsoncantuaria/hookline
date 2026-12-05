import type { Db } from "../../db/database.js";
import { DEFAULT_RETRY_POLICY } from "../retry.js";
import { LEASE_MS, type DeliveryRow } from "./types.js";

export function createDelivery(
  db: Db,
  params: { organizationId: number; messageId: number; endpointId: number; maxAttempts?: number; now?: Date },
): number {
  const now = (params.now ?? new Date()).toISOString();
  const res = db
    .prepare(
      `INSERT INTO deliveries (organization_id, message_id, endpoint_id, status, attempt_count, max_attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
    )
    .run(
      params.organizationId,
      params.messageId,
      params.endpointId,
      params.maxAttempts ?? DEFAULT_RETRY_POLICY.maxAttempts,
      now,
      now,
      now,
    );
  return Number(res.lastInsertRowid);
}

export function claimNextDelivery(db: Db, now: Date, leaseMs = LEASE_MS): DeliveryRow | null {
  const nowIsoStr = now.toISOString();
  const leaseUntil = new Date(now.getTime() + leaseMs).toISOString();
  // Atomic claim: a single UPDATE with a subselect. node:sqlite is synchronous.
  const row = db
    .prepare(
      `UPDATE deliveries
     SET status = 'delivering', lease_until = ?, updated_at = ?
     WHERE id = (
       SELECT d.id FROM deliveries d
       JOIN endpoints e ON e.id = d.endpoint_id
       WHERE (
         d.status = 'pending'
         OR (d.status = 'retrying' AND d.next_attempt_at IS NOT NULL AND d.next_attempt_at <= ?)
         OR (d.status = 'delivering' AND d.lease_until IS NOT NULL AND d.lease_until <= ?)
       )
       AND e.status = 'active'
       ORDER BY CASE WHEN d.status = 'delivering' THEN 0 ELSE 1 END, d.next_attempt_at IS NULL DESC, d.next_attempt_at ASC, d.id ASC
       LIMIT 1
     )
     RETURNING *`,
    )
    .get(leaseUntil, nowIsoStr, nowIsoStr, nowIsoStr) as DeliveryRow | undefined;
  return row ?? null;
}

export function recoverStaleLeases(db: Db, now: Date): number {
  const nowIsoStr = now.toISOString();
  const res = db
    .prepare(
      `UPDATE deliveries
     SET status = 'retrying', lease_until = NULL, updated_at = ?,
         next_attempt_at = ?
     WHERE status = 'delivering' AND lease_until IS NOT NULL AND lease_until <= ?`,
    )
    .run(nowIsoStr, nowIsoStr, nowIsoStr);
  return Number(res.changes);
}

export function replayDelivery(db: Db, deliveryId: number, now: Date): boolean {
  const row = db.prepare("SELECT id, endpoint_id FROM deliveries WHERE id = ?").get(deliveryId) as
    { id: number; endpoint_id: number } | undefined;
  if (!row) return false;
  const endpoint = db.prepare("SELECT status FROM endpoints WHERE id = ?").get(row.endpoint_id) as
    { status: string } | undefined;
  if (!endpoint) return false;
  const nowIsoStr = now.toISOString();
  db.prepare(
    `UPDATE deliveries SET status='pending', next_attempt_at=?, lease_until=NULL, updated_at=?, last_error=NULL WHERE id=?`,
  ).run(nowIsoStr, nowIsoStr, deliveryId);
  return true;
}

export function recoverDeliveriesSince(db: Db, orgId: number, sinceIso: string, now: Date): number {
  const nowIsoStr = now.toISOString();
  const res = db
    .prepare(
      `UPDATE deliveries SET status='pending', next_attempt_at=?, lease_until=NULL, updated_at=?, last_error=NULL
     WHERE organization_id=? AND status IN ('failed','dead','retrying') AND created_at >= ?`,
    )
    .run(nowIsoStr, nowIsoStr, orgId, sinceIso);
  return Number(res.changes);
}

export function deadLetterDeliveries(db: Db, orgId: number): DeliveryRow[] {
  return db
    .prepare(
      `SELECT d.* FROM deliveries d WHERE d.organization_id=? AND d.status='dead' ORDER BY d.updated_at DESC LIMIT 200`,
    )
    .all(orgId) as unknown as DeliveryRow[];
}
