import type { z } from "zod";
import type { Mailer } from "../lib/mailer.js";

export interface ConnectorContext {
  dryRun: boolean;
  now: Date;
  destinationUrl: string;
}

export interface ConnectorRequest {
  url: string;
  method: "POST" | "PUT";
  headers: Record<string, string>;
  body: string;
}

export interface ConnectorResult {
  ok: boolean;
  dryRun: boolean;
  request?: ConnectorRequest;
  note?: string;
  output?: unknown;
}

export interface ConnectorHttpResponse {
  ok: boolean;
  httpStatus: number | null;
  responseBody: string;
  error: string | null;
  latencyMs: number;
}

export type ConnectorSendHttp = (request: ConnectorRequest) => Promise<ConnectorHttpResponse>;

export interface ConnectorDeps {
  mailer?: Mailer;
  sendHttp: ConnectorSendHttp;
}

export interface ConnectorExecution extends ConnectorHttpResponse {
  request: ConnectorRequest;
}

/**
 * A connector is self-contained: it validates its own input (the event) and
 * configuration (the credentials), builds the destination request, and may
 * execute it when the destination is not plain HTTP (for example email).
 */
export interface ConnectorDefinition {
  type: string;
  name: string;
  description: string;
  notSupported: readonly string[];
  inputSchema: z.ZodType<unknown>;
  configSchema: z.ZodType<unknown>;
  buildRequest(input: unknown, config: unknown, ctx: ConnectorContext): ConnectorRequest;
  dryRunResult?(input: unknown, config: unknown, ctx: ConnectorContext): ConnectorResult;
  execute?(
    input: unknown,
    config: unknown,
    ctx: ConnectorContext,
    deps: ConnectorDeps,
  ): Promise<ConnectorExecution>;
}

export function withHttpResponse(
  request: ConnectorRequest,
  response: ConnectorHttpResponse,
): ConnectorExecution {
  return { ...response, request };
}

export function redactAuthorization(request: ConnectorRequest): ConnectorRequest {
  const headers = { ...request.headers };
  if (headers.authorization) headers.authorization = "Bearer [redacted]";
  return { ...request, headers };
}
