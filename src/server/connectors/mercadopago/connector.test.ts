import { describe, it, expect } from "vitest";
import { buildConnectorRequest } from "../registry.js";
import {
  buildMercadoPagoPreference,
  buildMercadoPagoSignature,
  verifyMercadoPagoSignature,
} from "./connector.js";

describe("mercadopago connector", () => {
  it("builds a preference item in BRL", () => {
    const preference = buildMercadoPagoPreference({
      title: "Plan",
      quantity: 2,
      unitPrice: 49.9,
      externalReference: "order-1",
    });
    expect(preference.items[0]?.currency_id).toBe("BRL");
    expect(preference.external_reference).toBe("order-1");
  });

  it("builds a request to the preferences endpoint", () => {
    const request = buildConnectorRequest(
      "mercadopago",
      { title: "Plan", quantity: 1, unitPrice: 10 },
      { accessToken: "tok" },
      { dryRun: false, now: new Date(), destinationUrl: "" },
    );
    expect(request.url).toBe("https://api.mercadopago.com/checkout/preferences");
    expect(request.headers.authorization).toBe("Bearer tok");
  });

  it("verifies a valid x-signature", () => {
    const header = buildMercadoPagoSignature({
      dataId: "123",
      requestId: "req-1",
      ts: "1700000000",
      secret: "mp-secret",
    });
    const valid = verifyMercadoPagoSignature({
      dataId: "123",
      requestId: "req-1",
      header,
      secret: "mp-secret",
      nowSeconds: 1700000000,
    });
    expect(valid).toBe(true);
  });

  it("rejects a signature for different data", () => {
    const header = buildMercadoPagoSignature({
      dataId: "123",
      requestId: "req-1",
      ts: "1700000000",
      secret: "mp-secret",
    });
    const valid = verifyMercadoPagoSignature({
      dataId: "124",
      requestId: "req-1",
      header,
      secret: "mp-secret",
      nowSeconds: 1700000000,
    });
    expect(valid).toBe(false);
  });

  it("rejects a stale signature", () => {
    const header = buildMercadoPagoSignature({
      dataId: "123",
      requestId: "req-1",
      ts: "1700000000",
      secret: "mp-secret",
    });
    const valid = verifyMercadoPagoSignature({
      dataId: "123",
      requestId: "req-1",
      header,
      secret: "mp-secret",
      nowSeconds: 1700000400,
    });
    expect(valid).toBe(false);
  });
});
