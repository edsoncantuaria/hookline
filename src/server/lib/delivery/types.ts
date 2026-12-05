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
