import crypto from "node:crypto";
import { z } from "zod";
import type { ConnectorDefinition } from "./types.js";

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

// Mercado Pago x-signature: "ts=<ts>,v1=<hmac>" where manifest is built from request data.
// Documented form: data.id from query/body; signed template: "id:[data.id];request-id:[x-request-id];ts:[ts];"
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
    params.header.split(",").map((p) => {
      const [k, ...rest] = p.split("=");
      return [k?.trim() ?? "", rest.join("=").trim()];
    }),
  );
  const ts = parts["ts"];
  const v1 = parts["v1"];
  if (!ts || !v1) return false;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tol = params.toleranceSeconds ?? 300;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > tol) return false;
  const expected = buildMercadoPagoSignature({ dataId: params.dataId, requestId: params.requestId, ts, secret: params.secret });
  const expectedV1 = expected.split("v1=")[1] ?? "";
  const a = Buffer.from(expectedV1);
  const b = Buffer.from(v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const mercadopagoConnector: ConnectorDefinition<MercadoPagoInput, MercadoPagoConfig> = {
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
  buildRequest(input, config, ctx) {
    const preference = buildMercadoPagoPreference(input);
    return {
      url: ctx.destinationUrl || `${config.apiBaseUrl.replace(/\/$/, "")}/checkout/preferences`,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify(preference),
    };
  },
};
