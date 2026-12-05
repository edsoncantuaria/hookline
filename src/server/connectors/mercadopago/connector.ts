import crypto from "node:crypto";
import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";
import { redactAuthorization } from "../types.js";

export const mercadopagoInputSchema = z.object({
  title: z.string().min(1).max(256),
  quantity: z.number().int().positive().default(1),
  unitPrice: z.number().positive(),
  externalReference: z.string().min(1).max(128).default("hookline-order"),
});

export const mercadopagoConfigSchema = z.object({
  accessToken: z.string().min(1).default("sandbox-token"),
  webhookSecret: z.string().min(1).default("mp-secret"),
  apiBaseUrl: z.string().url().default("https://api.mercadopago.com"),
});

export type MercadoPagoInput = z.infer<typeof mercadopagoInputSchema>;
export type MercadoPagoConfig = z.infer<typeof mercadopagoConfigSchema>;

export function buildMercadoPagoPreference(input: MercadoPagoInput) {
  return {
    items: [
      {
        title: input.title,
        quantity: input.quantity,
        unit_price: input.unitPrice,
        currency_id: "BRL",
      },
    ],
    external_reference: input.externalReference,
  };
}

// Mercado Pago x-signature: "ts=<ts>,v1=<hmac>" over
// "id:<data.id>;request-id:<x-request-id>;ts:<ts>;".
export function buildMercadoPagoSignature(params: {
  dataId: string;
  requestId: string;
  ts: string;
  secret: string;
}): string {
  const manifest = `id:${params.dataId};request-id:${params.requestId};ts:${params.ts};`;
  const v1 = crypto.createHmac("sha256", params.secret).update(manifest).digest("hex");
  return `ts=${params.ts},v1=${v1}`;
}

export function verifyMercadoPagoSignature(params: {
  dataId: string;
  requestId: string;
  header: string;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const parts = Object.fromEntries(
    params.header.split(",").map((part) => {
      const [key, ...rest] = part.split("=");
      return [key?.trim() ?? "", rest.join("=").trim()];
    }),
  );
  const ts = parts["ts"];
  const v1 = parts["v1"];
  if (!ts || !v1) return false;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  const timestamp = Number(ts);
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > tolerance) return false;
  const expected = buildMercadoPagoSignature({
    dataId: params.dataId,
    requestId: params.requestId,
    ts,
    secret: params.secret,
  });
  const expectedV1 = expected.split("v1=")[1] ?? "";
  const expectedBuffer = Buffer.from(expectedV1);
  const providedBuffer = Buffer.from(v1);
  return (
    expectedBuffer.length === providedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, providedBuffer)
  );
}

export const mercadopagoConnector: ConnectorDefinition = {
  type: "mercadopago",
  name: "Mercado Pago",
  description: "Builds a Mercado Pago preference request and verifies x-signature webhooks.",
  notSupported: [
    "Does not create real charges in production.",
    "Does not handle OAuth or account onboarding.",
    "No payment confirmation UI.",
  ],
  inputSchema: mercadopagoInputSchema,
  configSchema: mercadopagoConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = mercadopagoInputSchema.parse(rawInput);
    const config = mercadopagoConfigSchema.parse(rawConfig);
    return {
      url: ctx.destinationUrl || `${config.apiBaseUrl.replace(/\/$/, "")}/checkout/preferences`,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify(buildMercadoPagoPreference(input)),
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const request = mercadopagoConnector.buildRequest(rawInput, rawConfig, ctx);
    return { ok: true, dryRun: true, request: redactAuthorization(request), output: JSON.parse(request.body) };
  },
};
