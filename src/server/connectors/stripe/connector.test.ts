import { describe, it, expect } from "vitest";
import { buildConnectorRequest } from "../registry.js";
import { buildStripeSignature, routeStripeEvent, verifyStripeSignature } from "./connector.js";

const payload = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded" });

describe("stripe connector", () => {
  it("verifies a fresh signature", () => {
    const signature = buildStripeSignature(payload, "whsec_test", 1700000000);
    expect(verifyStripeSignature(payload, signature, "whsec_test", 300, 1700000000)).toBe(true);
  });

  it("rejects a tampered payload", () => {
    const signature = buildStripeSignature(payload, "whsec_test", 1700000000);
    expect(verifyStripeSignature(`${payload}x`, signature, "whsec_test", 300, 1700000000)).toBe(false);
  });

  it("rejects a stale signature", () => {
    const signature = buildStripeSignature(payload, "whsec_test", 1700000000);
    expect(verifyStripeSignature(payload, signature, "whsec_test", 300, 1700000500)).toBe(false);
  });

  it("routes known events and falls back for unknown ones", () => {
    expect(routeStripeEvent({ id: "evt_1", type: "payment_intent.succeeded", data: {} })).toEqual({
      routed: true,
      action: "fulfill_order",
    });
    expect(routeStripeEvent({ id: "evt_2", type: "custom.event", data: {} })).toEqual({
      routed: false,
      action: "record_event",
    });
  });

  it("signs the outgoing request with the configured secret", () => {
    const now = new Date(1_700_000_000_000);
    const request = buildConnectorRequest(
      "stripe",
      { id: "evt_1", type: "payment_intent.succeeded", data: {} },
      { webhookSecret: "whsec_test" },
      { dryRun: false, now, destinationUrl: "https://sink.test/hook" },
    );
    expect(
      verifyStripeSignature(
        request.body,
        request.headers["stripe-signature"] ?? "",
        "whsec_test",
        300,
        1700000000,
      ),
    ).toBe(true);
  });
});
