import type { Db } from "../../db/database.js";
import { buildWebhookHeaders } from "../webhook-signature.js";
import { DEFAULT_RETRY_POLICY, type Clock, type RetryPolicy } from "../retry.js";
import { resolveAndValidateUrl, type DnsLookup } from "../ssrf.js";
import type { Mailer } from "../mailer.js";
import { defaultHttpSender, truncateUtf8 } from "./http.js";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  type DeliveryRow,
  type EndpointRow,
  type HttpSender,
  type MessageRow,
  type SendResult,
} from "./types.js";
import { recordFailure, recordSuccess } from "./record.js";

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

interface RunDeps {
  db: Db;
  clock: Clock;
  policy: RetryPolicy;
  lookup?: DnsLookup;
  sender: HttpSender;
  mailer?: Mailer;
  allowPrivateNetworks: boolean;
  random: () => number;
  timeoutMs: number;
  userAgent: string;
}

interface Run {
  deps: RunDeps;
  delivery: DeliveryRow;
  endpoint: EndpointRow;
  message: MessageRow;
  payload: string;
  attemptNumber: number;
}

type BuiltRequest =
  | { kind: "request"; requestUrl: string; headers: Record<string, string>; body: string }
  | { kind: "executed"; result: SendResult }
  | { kind: "failed"; status: "retrying" | "dead" };

function normalizeDeps(deps: ProcessDeps): RunDeps {
  return {
    db: deps.db,
    clock: deps.clock,
    policy: deps.policy ?? DEFAULT_RETRY_POLICY,
    lookup: deps.lookup,
    sender: deps.sender ?? defaultHttpSender,
    mailer: deps.mailer,
    allowPrivateNetworks: deps.allowPrivateNetworks,
    random: deps.random ?? Math.random,
    timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    userAgent: deps.userAgent ?? "Hookline/0.1.0",
  };
}

export async function processDelivery(
  deliveryId: number,
  deps: ProcessDeps,
): Promise<"succeeded" | "retrying" | "dead" | "skipped"> {
  const run = loadRun(deliveryId, deps);
  if (typeof run === "string") return run;

  const blocked = await blockedReason(run);
  if (blocked) return fail(run, { error: blocked, disableOnFailure: true });

  const built = await buildOutgoing(run);
  if (built.kind === "failed") return built.status;
  const result =
    built.kind === "executed"
      ? built.result
      : await run.deps.sender({
          url: built.requestUrl,
          headers: built.headers,
          body: built.body,
          timeoutMs: run.deps.timeoutMs,
        });
  return settle(run, result);
}

function loadRun(deliveryId: number, deps: ProcessDeps): Run | "skipped" | "dead" {
  const runDeps = normalizeDeps(deps);
  const delivery = runDeps.db.prepare("SELECT * FROM deliveries WHERE id = ?").get(deliveryId) as
    DeliveryRow | undefined;
  if (!delivery) return "skipped";
  if (!["delivering", "pending", "retrying"].includes(delivery.status)) return "skipped";

  const endpoint = runDeps.db.prepare("SELECT * FROM endpoints WHERE id = ?").get(delivery.endpoint_id) as
    EndpointRow | undefined;
  const message = runDeps.db.prepare("SELECT * FROM messages WHERE id = ?").get(delivery.message_id) as
    MessageRow | undefined;
  if (!endpoint || !message) {
    markDead(runDeps, deliveryId, "missing endpoint or message");
    return "dead";
  }
  if (endpoint.status !== "active") {
    markDead(runDeps, deliveryId, `endpoint ${endpoint.status}`);
    return "dead";
  }
  return {
    deps: runDeps,
    delivery,
    endpoint,
    message,
    payload: message.payload_json,
    attemptNumber: delivery.attempt_count + 1,
  };
}

function markDead(deps: RunDeps, deliveryId: number, reason: string): void {
  deps.db
    .prepare("UPDATE deliveries SET status='dead', last_error=?, updated_at=?, lease_until=NULL WHERE id=?")
    .run(reason, deps.clock.now().toISOString(), deliveryId);
}

async function blockedReason(run: Run): Promise<string | null> {
  try {
    await resolveAndValidateUrl(
      run.endpoint.url,
      { allowPrivateNetworks: run.deps.allowPrivateNetworks, allowHttp: run.deps.allowPrivateNetworks },
      run.deps.lookup,
    );
    return null;
  } catch (err) {
    return `blocked: ${err instanceof Error ? err.message : "blocked destination"}`;
  }
}

function plainRequest(run: Run): BuiltRequest {
  const timestamp = Math.floor(run.deps.clock.now().getTime() / 1000);
  const headers = buildWebhookHeaders(run.endpoint.secret, run.message.uid, timestamp, run.payload);
  headers["user-agent"] = run.deps.userAgent;
  headers["content-type"] = "application/json";
  return { kind: "request", requestUrl: run.endpoint.url, headers, body: run.payload };
}

async function connectorRequest(run: Run, type: string): Promise<BuiltRequest> {
  const { getConnector, buildConnectorRequest, executeConnectorDelivery } = await import("../../connectors/index.js");
  const connector = getConnector(type);
  if (!connector) return { kind: "failed", status: fail(run, { error: `unknown connector: ${type}` }) };

  try {
    const input: unknown = JSON.parse(run.payload);
    const config: unknown = JSON.parse(run.endpoint.connector_config_json || "{}");
    const ctx = { dryRun: false, now: run.deps.clock.now(), destinationUrl: run.endpoint.url };
    if (connector.execute) {
      const exec = await executeConnectorDelivery({
        type,
        input,
        config,
        ctx,
        mailer: run.deps.mailer,
        sendHttp: async (req) =>
          run.deps.sender({ url: req.url, headers: req.headers, body: req.body, timeoutMs: run.deps.timeoutMs }),
      });
      return {
        kind: "executed",
        result: {
          ok: exec.ok,
          httpStatus: exec.httpStatus,
          latencyMs: exec.latencyMs,
          responseBody: truncateUtf8(exec.responseBody ?? "", MAX_RESPONSE_BYTES),
          error: exec.error,
          finalUrl: run.endpoint.url,
          requestHeaders: exec.request.headers,
        },
      };
    }
    const request = buildConnectorRequest(type, input, config, ctx);
    return {
      kind: "request",
      requestUrl: request.url,
      headers: { ...request.headers, "user-agent": run.deps.userAgent },
      body: request.body,
    };
  } catch (err) {
    return {
      kind: "failed",
      status: fail(run, { error: `connector error: ${err instanceof Error ? err.message : String(err)}` }),
    };
  }
}

function buildOutgoing(run: Run): Promise<BuiltRequest> {
  if (!run.endpoint.connector_type) return Promise.resolve(plainRequest(run));
  return connectorRequest(run, run.endpoint.connector_type);
}

function settle(run: Run, result: SendResult): "succeeded" | "retrying" | "dead" {
  const base = {
    db: run.deps.db,
    clock: run.deps.clock,
    policy: run.deps.policy,
    random: run.deps.random,
    delivery: run.delivery,
    endpoint: run.endpoint,
    attemptNumber: run.attemptNumber,
    httpStatus: result.httpStatus,
    latencyMs: result.latencyMs,
    responseBody: result.responseBody,
    requestHeaders: result.requestHeaders,
    requestBody: run.payload,
  };
  if (result.ok) return recordSuccess({ ...base, result });
  if (result.httpStatus === 410) {
    return recordFailure({ ...base, error: result.error ?? "HTTP 410 Gone", disableOn410: true });
  }
  return recordFailure({ ...base, error: result.error ?? `HTTP ${result.httpStatus ?? "error"}` });
}

function fail(
  run: Run,
  partial: { error: string; disableOnFailure?: boolean; disableOn410?: boolean },
): "retrying" | "dead" {
  return recordFailure({
    db: run.deps.db,
    clock: run.deps.clock,
    policy: run.deps.policy,
    random: run.deps.random,
    delivery: run.delivery,
    endpoint: run.endpoint,
    attemptNumber: run.attemptNumber,
    httpStatus: null,
    latencyMs: 0,
    responseBody: "",
    requestHeaders: {},
    requestBody: run.payload,
    ...partial,
  });
}
