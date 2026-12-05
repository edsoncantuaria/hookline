import type { z } from "zod";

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

export interface ConnectorDefinition<TInput = unknown, TConfig = unknown> {
  type: string;
  name: string;
  description: string;
  notSupported: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputSchema: z.ZodType<TInput, z.ZodTypeDef, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  configSchema: z.ZodType<TConfig, z.ZodTypeDef, any>;
  buildRequest: (input: TInput, config: TConfig, ctx: ConnectorContext) => ConnectorRequest;
  dryRunResult?: (input: TInput, config: TConfig, ctx: ConnectorContext) => ConnectorResult;
}
