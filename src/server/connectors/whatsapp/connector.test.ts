import { describe, it, expect } from "vitest";
import { buildConnectorRequest, validateConnectorInput } from "../registry.js";
import { whatsappConnector } from "./connector.js";

const config = { phoneNumberId: "123", accessToken: "tok", apiBaseUrl: "https://graph.test" };
const ctx = { dryRun: false, now: new Date(), destinationUrl: "https://graph.test/123/messages" };

describe("whatsapp connector", () => {
  it("builds a template payload with the bearer token", () => {
    const request = buildConnectorRequest(
      "whatsapp",
      { to: "+5511999999999", template: "order_confirmed", language: "pt_BR", components: [] },
      config,
      ctx,
    );
    const body = JSON.parse(request.body) as {
      messaging_product: string;
      to: string;
      template: { name: string };
    };
    expect(body.messaging_product).toBe("whatsapp");
    expect(body.to).toBe("+5511999999999");
    expect(body.template.name).toBe("order_confirmed");
    expect(request.headers.authorization).toBe("Bearer tok");
  });

  it("rejects a phone number that is not E.164", () => {
    expect(() => validateConnectorInput("whatsapp", { to: "11999999999", template: "x" })).toThrow();
  });

  it("rejects a template name with uppercase characters", () => {
    expect(() => validateConnectorInput("whatsapp", { to: "+5511999999999", template: "Order" })).toThrow();
  });

  it("redacts the access token in dry-run output", () => {
    const result = whatsappConnector.dryRunResult?.(
      { to: "+5511999999999", template: "order_confirmed" },
      config,
      ctx,
    );
    expect(result?.request?.headers.authorization).toBe("Bearer [redacted]");
  });
});
