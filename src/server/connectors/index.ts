import type { ConnectorDefinition, ConnectorResult, ConnectorContext } from "./types.js";
import { whatsappConnector } from "./whatsapp.js";
import { pixConnector } from "./pix.js";
import { mercadopagoConnector } from "./mercadopago.js";
import { stripeConnector } from "./stripe.js";
import { googleSheetsConnector } from "./googlesheets.js";
import { n8nConnector } from "./n8n.js";
import { emailConnector } from "./email.js";
import { blingConnector } from "./bling.js";
import type { Mailer } from "../lib/mailer.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyConnector = ConnectorDefinition<any, any>;

export const connectors: Record<string, AnyConnector> = {
  whatsapp: whatsappConnector as AnyConnector,
  pix: pixConnector as AnyConnector,
  mercadopago: mercadopagoConnector as AnyConnector,
  stripe: stripeConnector as AnyConnector,
  googlesheets: googleSheetsConnector as AnyConnector,
  n8n: n8nConnector as AnyConnector,
  email: emailConnector as AnyConnector,
  bling: blingConnector as AnyConnector,
};

export function getConnector(type: string): AnyConnector | null {
  return connectors[type] ?? null;
}

export function listConnectors() {
  return Object.values(connectors).map((c) => ({
    type: c.type,
    name: c.name,
    description: c.description,
    notSupported: c.notSupported,
  }));
}

export function validateConnectorInput(type: string, input: unknown): unknown {
  const c = getConnector(type);
  if (!c) throw new Error(`Unknown connector: ${type}`);
  return c.inputSchema.parse(input);
}

export function validateConnectorConfig(type: string, config: unknown): unknown {
  const c = getConnector(type);
  if (!c) throw new Error(`Unknown connector: ${type}`);
  return c.configSchema.parse(config);
}

export function buildConnectorRequest(type: string, input: unknown, config: unknown, ctx: ConnectorContext) {
  const c = getConnector(type);
  if (!c) throw new Error(`Unknown connector: ${type}`);
  const parsedInput = c.inputSchema.parse(input);
  const parsedConfig = c.configSchema.parse(config);
  return c.buildRequest(parsedInput, parsedConfig, ctx);
}

export function dryRunConnector(type: string, input: unknown, config: unknown, ctx: ConnectorContext): ConnectorResult {
  const c = getConnector(type);
  if (!c) throw new Error(`Unknown connector: ${type}`);
  const parsedInput = c.inputSchema.parse(input);
  const parsedConfig = c.configSchema.parse(config);
  if (c.dryRunResult) return c.dryRunResult(parsedInput, parsedConfig, ctx);
  const req = c.buildRequest(parsedInput, parsedConfig, ctx);
  return { ok: true, dryRun: true, request: req, output: JSON.parse(req.body) };
}

export async function executeConnectorDelivery(params: {
  type: string;
  input: unknown;
  config: unknown;
  ctx: ConnectorContext;
  mailer: Mailer;
  sendHttp: (req: { url: string; method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; httpStatus: number | null; responseBody: string; error: string | null; latencyMs: number }>;
}): Promise<{ ok: boolean; httpStatus: number | null; responseBody: string; error: string | null; latencyMs: number; request: { url: string; method: string; headers: Record<string, string>; body: string } }> {
  const c = getConnector(params.type);
  if (!c) throw new Error(`Unknown connector: ${params.type}`);
  const parsedInput = c.inputSchema.parse(params.input);
  const parsedConfig = c.configSchema.parse(params.config);
  const req = c.buildRequest(parsedInput, parsedConfig, params.ctx);

  if (params.type === "email") {
    // Email connector: SMTP configurable; log transport in demo.
    const cfg = parsedConfig as { useLogTransport: boolean; from: string; smtpHost: string; smtpPort: number; smtpUser: string; smtpPass: string };
    const inp = parsedInput as { to: string; subject: string; text: string; html?: string };
    const started = Date.now();
    try {
      if (cfg.useLogTransport) {
        await params.mailer.send({ to: inp.to, subject: inp.subject, text: inp.text, html: inp.html ?? `<p>${inp.text}</p>` });
        return { ok: true, httpStatus: 200, responseBody: "logged", error: null, latencyMs: Date.now() - started, request: req };
      }
      // real SMTP path (not used in demo)
      const nodemailer = await import("nodemailer");
      const transport = nodemailer.default.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
      });
      await transport.sendMail({ from: cfg.from, to: inp.to, subject: inp.subject, text: inp.text, html: inp.html });
      return { ok: true, httpStatus: 200, responseBody: "sent", error: null, latencyMs: Date.now() - started, request: req };
    } catch (err) {
      return { ok: false, httpStatus: null, responseBody: "", error: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started, request: req };
    }
  }

  const res = await params.sendHttp(req);
  return { ...res, request: req };
}
