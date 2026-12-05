import crypto from "node:crypto";
import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";

export const stripeInputSchema = z.object({
  id: z.string().min(1).default(() => `evt_${crypto.randomBytes(8).toString("hex")}`),
  type: z.string().min(1),
  data: z.record(z.unknown()).default({}),
});

export const stripeConfigSchema = z.object({
  webhookSecret: z.string().min(1).default("whsec_test"),
  toleranceSeconds: z.number().int().positive().default(300),
});

export type StripeInput = z.infer<typeof stripeInputSchema>;
export type StripeConfig = z.infer<typeof stripeConfigSchema>;

export function buildStripeSignature(payload: string, secret: string, timestamp: number): string {
  const signed = `${timestamp}.${payload}`;
  const sig = crypto.createHmac("sha256", secret).update(signed).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

export function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
  toleranceSeconds: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.split("=");
      return [key?.trim() ?? "", rest.join("=")];
    }),
  );
  const timestamp = Number(parts["t"]);
  const v1 = parts["v1"];
  if (!Number.isFinite(timestamp) || !v1) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(v1);
  return (
    expectedBuffer.length === providedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, providedBuffer)
  );
}

const STRIPE_EVENT_ROUTES: Record<string, string> = {
  "payment_intent.succeeded": "fulfill_order",
  "payment_intent.payment_failed": "notify_failure",
  "checkout.session.completed": "fulfill_checkout",
  "charge.refunded": "record_refund",
  "customer.subscription.updated": "sync_subscription",
};

export function routeStripeEvent(input: StripeInput): { routed: boolean; action: string } {
  const action = STRIPE_EVENT_ROUTES[input.type] ?? "record_event";
  return { routed: Boolean(STRIPE_EVENT_ROUTES[input.type]), action };
}

export const stripeConnector: ConnectorDefinition = {
  type: "stripe",
  name: "Stripe",
  description: "Verifies Stripe webhook signatures and routes events.",
  notSupported: [
    "Does not create charges or refunds.",
    "Does not manage Stripe products or customers.",
    "Signature verification is local; no Stripe API calls.",
  ],
  inputSchema: stripeInputSchema,
  configSchema: stripeConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = stripeInputSchema.parse(rawInput);
    const config = stripeConfigSchema.parse(rawConfig);
    const body = JSON.stringify({
      id: input.id,
      type: input.type,
      data: { object: input.data },
      source: "hookline",
    });
    const timestamp = Math.floor(ctx.now.getTime() / 1000);
    return {
      url: ctx.destinationUrl,
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": buildStripeSignature(body, config.webhookSecret, timestamp),
      },
      body,
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const request = stripeConnector.buildRequest(rawInput, rawConfig, ctx);
    return { ok: true, dryRun: true, request, output: JSON.parse(request.body) };
  },
};
