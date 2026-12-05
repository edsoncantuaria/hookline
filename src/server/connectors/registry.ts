import type {
  ConnectorContext,
  ConnectorDefinition,
  ConnectorExecution,
  ConnectorRequest,
  ConnectorResult,
  ConnectorSendHttp,
} from "./types.js";
import { withHttpResponse } from "./types.js";
import { whatsappConnector } from "./whatsapp/connector.js";
import { pixConnector } from "./pix/connector.js";
import { mercadopagoConnector } from "./mercadopago/connector.js";
import { stripeConnector } from "./stripe/connector.js";
import { googleSheetsConnector } from "./googlesheets/connector.js";
import { n8nConnector } from "./n8n/connector.js";
import { emailConnector } from "./email/connector.js";
import { blingConnector } from "./bling/connector.js";
import type { Mailer } from "../lib/mailer.js";

/**
 * Adding a connector means adding one folder with `connector.ts` (contract,
 * input schema, credential schema, README and tests) and appending it here.
 * Nothing else in the server knows connector names.
 */
export const connectors: readonly ConnectorDefinition[] = [
  whatsappConnector,
  pixConnector,
  mercadopagoConnector,
  stripeConnector,
  googleSheetsConnector,
  n8nConnector,
  emailConnector,
  blingConnector,
];

const connectorsByType = new Map(connectors.map((connector) => [connector.type, connector]));

export function getConnector(type: string): ConnectorDefinition | null {
  return connectorsByType.get(type) ?? null;
}

export function requireConnector(type: string): ConnectorDefinition {
  const connector = getConnector(type);
  if (!connector) throw new Error(`Unknown connector: ${type}`);
  return connector;
}

export function listConnectors() {
  return connectors.map((connector) => ({
    type: connector.type,
    name: connector.name,
    description: connector.description,
    notSupported: connector.notSupported,
  }));
}

export function validateConnectorInput(type: string, input: unknown): unknown {
  return requireConnector(type).inputSchema.parse(input);
}

export function validateConnectorConfig(type: string, config: unknown): unknown {
  return requireConnector(type).configSchema.parse(config);
}

export function buildConnectorRequest(
  type: string,
  input: unknown,
  config: unknown,
  ctx: ConnectorContext,
): ConnectorRequest {
  return requireConnector(type).buildRequest(input, config, ctx);
}

export function dryRunConnector(
  type: string,
  input: unknown,
  config: unknown,
  ctx: ConnectorContext,
): ConnectorResult {
  const connector = requireConnector(type);
  if (connector.dryRunResult) return connector.dryRunResult(input, config, ctx);
  const request = connector.buildRequest(input, config, ctx);
  return { ok: true, dryRun: true, request, output: JSON.parse(request.body) };
}

export async function executeConnectorDelivery(params: {
  type: string;
  input: unknown;
  config: unknown;
  ctx: ConnectorContext;
  mailer?: Mailer;
  sendHttp: ConnectorSendHttp;
}): Promise<ConnectorExecution> {
  const connector = requireConnector(params.type);
  if (connector.execute) {
    return connector.execute(params.input, params.config, params.ctx, {
      mailer: params.mailer,
      sendHttp: params.sendHttp,
    });
  }
  const request = connector.buildRequest(params.input, params.config, params.ctx);
  return withHttpResponse(request, await params.sendHttp(request));
}
