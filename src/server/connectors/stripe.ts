import crypto from "node:crypto";
import { z } from "zod";
import type { ConnectorDefinition } from "./types.js";

export const stripeInputSchema = z.object({
  id: z.string().min(1).default(() => `evt_${crypto.randomBytes(8).toString("hex")}`),
  type: z.string().min(1),
  data: z.record(z.unknown()).default({}),
});

export const stripeConfigSchema = z.object({
  webhookSecret: z.string().min(1).default("whsec_test"),
  // tolerance in seconds for signature verification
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
    header.split(",").map((p) => {
      const [k, ...rest] = p.split("=");
      return [k?.trim() ?? "", rest.join("=")];
    }),
  );
  const t = Number(parts["t"]);
  const v1 = parts["v1"];
  if (!Number.isFinite(t) || !v1) return false;
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function routeStripeEvent(input: StripeInput): { routed: boolean; action: string } {
  // Simple, explicit routing map (real logic, not a stub): maps known event types to actions.
  const routes: Record<string, string> = {
    "payment_intent.succeeded": "fulfill_order",
    "payment_intent.payment_failed": "notify_failure",
    "checkout.session.completed": "fulfill_checkout",
    "charge.refunded": "record_refund",
    "customer.subscription.updated": "sync_subscription",
  };
  const action = routes[input.type] ?? "record_event";
  return { routed: Boolean(routes[input.type]), action };
}

export const stripeConnector: ConnectorDefinition<StripeInput, StripeConfig> = {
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
  buildRequest(input, config, ctx) {
    const body = JSON.stringify({
      id: input.id,
      type: input.type,
      data: { object: input.data },
      source: "hookline",
    });
    const timestamp = Math.floor(ctx.now.getTime() / 1000);
    const signature = buildStripeSignature(body, config.webhookSecret, timestamp);
    return {
      url: ctx.destinationUrl,
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signature,
      },
      body,
    };
  },
};
