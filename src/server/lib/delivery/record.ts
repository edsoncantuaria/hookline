import type { Db } from "../../db/database.js";
import { transaction } from "../../db/database.js";
import { computeNextAttemptAt, shouldDisableForFailureStreak, type Clock, type RetryPolicy } from "../retry.js";
import type { DeliveryRow, EndpointRow, SendResult } from "./types.js";

interface SuccessArgs {
  db: Db;
  clock: Clock;
  delivery: DeliveryRow;
  endpoint: EndpointRow;
  attemptNumber: number;
  result: SendResult;
  requestBody: string;
}

export function recordSuccess(args: SuccessArgs): "succeeded" {
  const { db, clock, delivery, endpoint, attemptNumber, result, requestBody } = args;
  const now = clock.now().toISOString();
  transaction(db, () => {
    db.prepare(
      `INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at)
       VALUES (?, ?, 'succeeded', ?, ?, ?, NULL, ?, ?, ?)`,
    ).run(
      delivery.id,
      attemptNumber,
      result.httpStatus,
      result.latencyMs,
      result.responseBody,
      JSON.stringify(result.requestHeaders),
      requestBody,
      now,
    );
    db.prepare(
      `UPDATE deliveries SET status='succeeded', attempt_count=?, last_attempt_at=?, last_http_status=?, last_error=NULL, last_latency_ms=?, next_attempt_at=NULL, lease_until=NULL, updated_at=? WHERE id=?`,
    ).run(attemptNumber, now, result.httpStatus, result.latencyMs, now, delivery.id);
    db.prepare(
      `UPDATE endpoints SET consecutive_failures=0, first_failure_at=NULL, last_failure_at=NULL, updated_at=? WHERE id=?`,
    ).run(now, endpoint.id);
  });
  return "succeeded";
}

export interface FailureArgs {
  db: Db;
  clock: Clock;
  policy: RetryPolicy;
  random: () => number;
  delivery: DeliveryRow;
  endpoint: EndpointRow;
  attemptNumber: number;
  httpStatus: number | null;
  latencyMs: number;
  responseBody: string;
  error: string;
  requestHeaders: Record<string, string>;
  requestBody: string;
  disableOn410?: boolean;
  disableOnFailure?: boolean;
}

export function recordFailure(args: FailureArgs): "retrying" | "dead" {
  const {
    db,
    clock,
    policy,
    random,
    delivery,
    endpoint,
    attemptNumber,
    httpStatus,
    latencyMs,
    responseBody,
    error,
    requestHeaders,
    requestBody,
  } = args;
  const nowDate = clock.now();
  const now = nowDate.toISOString();
  const next = computeNextAttemptAt(attemptNumber, policy, clock, random);
  const dead = next === null;
  const status = dead ? "dead" : "retrying";

  transaction(db, () => {
    db.prepare(
      `INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at)
       VALUES (?, ?, 'failed', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      delivery.id,
      attemptNumber,
      httpStatus,
      latencyMs,
      responseBody,
      error,
      JSON.stringify(requestHeaders),
      requestBody,
      now,
    );

    db.prepare(
      `UPDATE deliveries SET status=?, attempt_count=?, last_attempt_at=?, last_http_status=?, last_error=?, last_latency_ms=?, next_attempt_at=?, lease_until=NULL, updated_at=? WHERE id=?`,
    ).run(status, attemptNumber, now, httpStatus, error, latencyMs, next ? next.toISOString() : null, now, delivery.id);

    const firstFailureAt = endpoint.first_failure_at ?? now;
    const consecutive = (endpoint.consecutive_failures ?? 0) + 1;

    let endpointStatus = endpoint.status;
    let disabledReason = endpoint.disabled_reason;
    let disabledAt = endpoint.disabled_at;

    if (args.disableOn410) {
      endpointStatus = "disabled";
      disabledReason = "disabled_410";
      disabledAt = now;
    } else if (shouldDisableForFailureStreak(firstFailureAt, nowDate)) {
      endpointStatus = "disabled";
      disabledReason = "disabled_failure_streak";
      disabledAt = now;
    }

    db.prepare(
      `UPDATE endpoints SET consecutive_failures=?, first_failure_at=?, last_failure_at=?, status=?, disabled_reason=?, disabled_at=?, updated_at=? WHERE id=?`,
    ).run(consecutive, firstFailureAt, now, endpointStatus, disabledReason, disabledAt, now, endpoint.id);
  });

  return status;
}
