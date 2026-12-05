import type { Db } from "../db/database.js";
import { transaction } from "../db/database.js";
import { buildWebhookHeaders } from "./webhook-signature.js";
import { computeNextAttemptAt, shouldDisableForFailureStreak, type Clock, type RetryPolicy, DEFAULT_RETRY_POLICY } from "./retry.js";
export type { Clock, RetryPolicy };
export type { DnsLookup };
import { resolveAndValidateUrl, type DnsLookup } from "./ssrf.js";
import type { Mailer } from "./mailer.js";

export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_RESPONSE_BYTES = 2048;
export const MAX_PAYLOAD_BYTES = 256 * 1024;
export const LEASE_MS = 30_000;

export interface DeliveryRow {
  id: number;
  organization_id: number;
  message_id: number;
  endpoint_id: number;
  status: string;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string | null;
  lease_until: string | null;
  last_attempt_at: string | null;
  last_http_status: number | null;
  last_error: string | null;
  last_latency_ms: number | null;
  created_at: string;
  updated_at: string;
}

export interface EndpointRow {
  id: number;
  organization_id: number;
  application_id: number | null;
  uid: string;
  description: string;
  url: string;
  secret: string;
  secret_secondary: string | null;
  status: string;
  disabled_reason: string | null;
  consecutive_failures: number;
  first_failure_at: string | null;
  last_failure_at: string | null;
  disabled_at: string | null;
  connector_type: string | null;
  connector_config_json: string;
  event_types_json: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: number;
  organization_id: number;
  application_id: number;
  uid: string;
  event_type: string;
  payload_json: string;
  idempotency_key: string | null;
  created_at: string;
}

export interface SendResult {
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  responseBody: string;
  error: string | null;
  finalUrl: string;
  requestHeaders: Record<string, string>;
}

export type HttpSender = (input: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}) => Promise<SendResult>;

function truncateUtf8(value: string, maxBytes: number): string {
  const buf = Buffer.from(value, "utf8");
  if (buf.length <= maxBytes) return value;
  return buf.subarray(0, maxBytes).toString("utf8");
}

export async function defaultHttpSender(input: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<SendResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  try {
    const res = await fetch(input.url, {
      method: "POST",
      headers: input.headers,
      body: input.body,
      redirect: "manual",
      signal: controller.signal,
    });
    // Treat redirects as failure (no follow). 3xx is not 2xx so it will be handled as failure too.
    const text = await res.text().catch(() => "");
    return {
      ok: res.status >= 200 && res.status < 300,
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      responseBody: truncateUtf8(text, MAX_RESPONSE_BYTES),
      error: null,
      finalUrl: input.url,
      requestHeaders: input.headers,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      responseBody: "",
      error: message.includes("aborted") ? "timeout" : message,
      finalUrl: input.url,
      requestHeaders: input.headers,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createDelivery(
  db: Db,
  params: { organizationId: number; messageId: number; endpointId: number; maxAttempts?: number; now?: Date },
): number {
  const now = (params.now ?? new Date()).toISOString();
  const res = db.prepare(
    `INSERT INTO deliveries (organization_id, message_id, endpoint_id, status, attempt_count, max_attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
  ).run(params.organizationId, params.messageId, params.endpointId, params.maxAttempts ?? DEFAULT_RETRY_POLICY.maxAttempts, now, now, now);
  return Number(res.lastInsertRowid);
}

export function claimNextDelivery(db: Db, now: Date, leaseMs = LEASE_MS): DeliveryRow | null {
  const nowIsoStr = now.toISOString();
  const leaseUntil = new Date(now.getTime() + leaseMs).toISOString();
  // Atomic claim: single UPDATE with subselect. node:sqlite is sync so no interleaving.
  const row = db.prepare(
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
  ).get(leaseUntil, nowIsoStr, nowIsoStr, nowIsoStr) as DeliveryRow | undefined;
  return row ?? null;
}

export function recoverStaleLeases(db: Db, now: Date): number {
  const nowIsoStr = now.toISOString();
  const res = db.prepare(
    `UPDATE deliveries
     SET status = 'retrying', lease_until = NULL, updated_at = ?,
         next_attempt_at = ?
     WHERE status = 'delivering' AND lease_until IS NOT NULL AND lease_until <= ?`,
  ).run(nowIsoStr, nowIsoStr, nowIsoStr);
  return Number(res.changes);
}

export interface ProcessDeps {
  db: Db;
  clock: Clock;
  policy?: RetryPolicy;
  lookup?: DnsLookup;
  sender?: HttpSender;
  mailer?: Mailer;
  allowPrivateNetworks: boolean;
  random?: () => number;
  timeoutMs?: number;
  userAgent?: string;
}

export async function processDelivery(deliveryId: number, deps: ProcessDeps): Promise<"succeeded" | "retrying" | "dead" | "skipped"> {
  const {
    db,
    clock,
    policy = DEFAULT_RETRY_POLICY,
    lookup,
    sender = defaultHttpSender,
    mailer,
    allowPrivateNetworks,
    random = Math.random,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    userAgent = "Hookline/0.1.0",
  } = deps;

  const delivery = db.prepare("SELECT * FROM deliveries WHERE id = ?").get(deliveryId) as DeliveryRow | undefined;
  if (!delivery) return "skipped";
  if (!["delivering", "pending", "retrying"].includes(delivery.status)) return "skipped";

  const endpoint = db.prepare("SELECT * FROM endpoints WHERE id = ?").get(delivery.endpoint_id) as EndpointRow | undefined;
  const message = db.prepare("SELECT * FROM messages WHERE id = ?").get(delivery.message_id) as MessageRow | undefined;
  if (!endpoint || !message) {
    db.prepare("UPDATE deliveries SET status='dead', last_error=?, updated_at=? WHERE id=?")
      .run("missing endpoint or message", clock.now().toISOString(), deliveryId);
    return "dead";
  }

  if (endpoint.status !== "active") {
    db.prepare("UPDATE deliveries SET status='dead', last_error=?, updated_at=?, lease_until=NULL WHERE id=?")
      .run(`endpoint ${endpoint.status}`, clock.now().toISOString(), deliveryId);
    return "dead";
  }

  const attemptNumber = delivery.attempt_count + 1;
  const timestamp = Math.floor(clock.now().getTime() / 1000);
  const payload = message.payload_json;

  // SSRF validation
  try {
    await resolveAndValidateUrl(endpoint.url, { allowPrivateNetworks, allowHttp: allowPrivateNetworks }, lookup);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "blocked destination";
    return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: null, latencyMs: 0, responseBody: "", error: `blocked: ${msg}`, requestHeaders: {}, requestBody: payload, disableOnFailure: true });
  }

  let requestUrl = endpoint.url;
  let headers: Record<string, string>;
  let body = payload;

  if (endpoint.connector_type) {
    // Connector mode: transform payload into destination format.
    const { getConnector, buildConnectorRequest, executeConnectorDelivery } = await import("../connectors/index.js");
    const connector = getConnector(endpoint.connector_type);
    if (!connector) {
      return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: null, latencyMs: 0, responseBody: "", error: `unknown connector: ${endpoint.connector_type}`, requestHeaders: {}, requestBody: payload });
    }
    try {
      const input = JSON.parse(payload);
      const config = JSON.parse(endpoint.connector_config_json || "{}");
      if (endpoint.connector_type === "email") {
        const mailerToUse = mailer;
        if (!mailerToUse) {
          return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: null, latencyMs: 0, responseBody: "", error: "email connector requires mailer", requestHeaders: {}, requestBody: payload });
        }
        const exec = await executeConnectorDelivery({
          type: endpoint.connector_type,
          input,
          config,
          ctx: { dryRun: false, now: clock.now(), destinationUrl: endpoint.url },
          mailer: mailerToUse,
          sendHttp: async (req) => sender({ url: req.url, headers: req.headers, body: req.body, timeoutMs }),
        });
        const result = { ok: exec.ok, httpStatus: exec.httpStatus, latencyMs: exec.latencyMs, responseBody: truncateUtf8(exec.responseBody ?? "", MAX_RESPONSE_BYTES), error: exec.error, finalUrl: requestUrl, requestHeaders: exec.request.headers };
        if (result.ok) return recordSuccess({ db, clock, delivery, endpoint, attemptNumber, result, requestBody: payload });
        if (result.httpStatus === 410) return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: result.httpStatus, latencyMs: result.latencyMs, responseBody: result.responseBody, error: result.error ?? "HTTP 410 Gone", requestHeaders: result.requestHeaders, requestBody: payload, disableOn410: true });
        return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: result.httpStatus, latencyMs: result.latencyMs, responseBody: result.responseBody, error: result.error ?? `HTTP ${result.httpStatus ?? "error"}`, requestHeaders: result.requestHeaders, requestBody: payload });
      }

      const req = buildConnectorRequest(endpoint.connector_type, input, config, { dryRun: false, now: clock.now(), destinationUrl: endpoint.url });
      requestUrl = req.url;
      headers = { ...req.headers, "user-agent": userAgent };
      body = req.body;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return recordFailure({ db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus: null, latencyMs: 0, responseBody: "", error: `connector error: ${msg}`, requestHeaders: {}, requestBody: payload });
    }
  } else {
    headers = buildWebhookHeaders(endpoint.secret, message.uid, timestamp, payload);
    headers["user-agent"] = userAgent;
    headers["content-type"] = "application/json";
  }

  const result = await sender({ url: requestUrl, headers, body, timeoutMs });

  if (result.ok) {
    return recordSuccess({ db, clock, delivery, endpoint, attemptNumber, result, requestBody: payload });
  }

  // 410 disables endpoint
  if (result.httpStatus === 410) {
    return recordFailure({
      db, clock, policy, random, delivery, endpoint, attemptNumber,
      httpStatus: result.httpStatus, latencyMs: result.latencyMs, responseBody: result.responseBody,
      error: result.error ?? "HTTP 410 Gone", requestHeaders: result.requestHeaders, requestBody: payload,
      disableOn410: true,
    });
  }

  return recordFailure({
    db, clock, policy, random, delivery, endpoint, attemptNumber,
    httpStatus: result.httpStatus, latencyMs: result.latencyMs, responseBody: result.responseBody,
    error: result.error ?? `HTTP ${result.httpStatus ?? "error"}`, requestHeaders: result.requestHeaders, requestBody: payload,
  });
}

interface SuccessArgs {
  db: Db; clock: Clock; delivery: DeliveryRow; endpoint: EndpointRow; attemptNumber: number; result: SendResult; requestBody: string;
}

function recordSuccess(args: SuccessArgs): "succeeded" {
  const { db, clock, delivery, endpoint, attemptNumber, result, requestBody } = args;
  const now = clock.now().toISOString();
  transaction(db, () => {
    db.prepare(
      `INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at)
       VALUES (?, ?, 'succeeded', ?, ?, ?, NULL, ?, ?, ?)`,
    ).run(delivery.id, attemptNumber, result.httpStatus, result.latencyMs, result.responseBody, JSON.stringify(result.requestHeaders), requestBody, now);
    db.prepare(
      `UPDATE deliveries SET status='succeeded', attempt_count=?, last_attempt_at=?, last_http_status=?, last_error=NULL, last_latency_ms=?, next_attempt_at=NULL, lease_until=NULL, updated_at=? WHERE id=?`,
    ).run(attemptNumber, now, result.httpStatus, result.latencyMs, now, delivery.id);
    db.prepare(
      `UPDATE endpoints SET consecutive_failures=0, first_failure_at=NULL, last_failure_at=NULL, updated_at=? WHERE id=?`,
    ).run(now, endpoint.id);
  });
  return "succeeded";
}

interface FailureArgs {
  db: Db; clock: Clock; policy: RetryPolicy; random: () => number; delivery: DeliveryRow; endpoint: EndpointRow;
  attemptNumber: number; httpStatus: number | null; latencyMs: number; responseBody: string; error: string;
  requestHeaders: Record<string, string>; requestBody: string; disableOn410?: boolean; disableOnFailure?: boolean;
}

function recordFailure(args: FailureArgs): "retrying" | "dead" {
  const { db, clock, policy, random, delivery, endpoint, attemptNumber, httpStatus, latencyMs, responseBody, error, requestHeaders, requestBody } = args;
  const nowDate = clock.now();
  const now = nowDate.toISOString();
  const next = computeNextAttemptAt(attemptNumber, policy, clock, random);
  const dead = next === null;
  const status = dead ? "dead" : "retrying";

  transaction(db, () => {
    db.prepare(
      `INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at)
       VALUES (?, ?, 'failed', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(delivery.id, attemptNumber, httpStatus, latencyMs, responseBody, error, JSON.stringify(requestHeaders), requestBody, now);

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

export function replayDelivery(db: Db, deliveryId: number, now: Date): boolean {
  const row = db.prepare("SELECT id, endpoint_id FROM deliveries WHERE id = ?").get(deliveryId) as { id: number; endpoint_id: number } | undefined;
  if (!row) return false;
  const endpoint = db.prepare("SELECT status FROM endpoints WHERE id = ?").get(row.endpoint_id) as { status: string } | undefined;
  if (!endpoint) return false;
  const nowIsoStr = now.toISOString();
  db.prepare(
    `UPDATE deliveries SET status='pending', next_attempt_at=?, lease_until=NULL, updated_at=?, last_error=NULL WHERE id=?`,
  ).run(nowIsoStr, nowIsoStr, deliveryId);
  return true;
}

export function recoverDeliveriesSince(db: Db, orgId: number, sinceIso: string, now: Date): number {
  const nowIsoStr = now.toISOString();
  const res = db.prepare(
    `UPDATE deliveries SET status='pending', next_attempt_at=?, lease_until=NULL, updated_at=?, last_error=NULL
     WHERE organization_id=? AND status IN ('failed','dead','retrying') AND created_at >= ?`,
  ).run(nowIsoStr, nowIsoStr, orgId, sinceIso);
  return Number(res.changes);
}

export function deadLetterDeliveries(db: Db, orgId: number): DeliveryRow[] {
  return db.prepare(
    `SELECT d.* FROM deliveries d WHERE d.organization_id=? AND d.status='dead' ORDER BY d.updated_at DESC LIMIT 200`,
  ).all(orgId) as unknown as DeliveryRow[];
}
