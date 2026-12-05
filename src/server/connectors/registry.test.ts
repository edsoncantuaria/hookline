import { describe, it, expect } from "vitest";
import {
  buildConnectorRequest,
  connectors,
  dryRunConnector,
  getConnector,
  listConnectors,
  requireConnector,
  validateConnectorConfig,
  validateConnectorInput,
} from "./index.js";

const ctx = { dryRun: true, now: new Date("2026-01-01T00:00:00Z"), destinationUrl: "https://sink.test/hook" };

describe("connector registry", () => {
  it("registers every connector exactly once", () => {
    const types = connectors.map((connector) => connector.type);
    expect(types).toEqual([...new Set(types)]);
    expect(types.sort()).toEqual(
      ["bling", "email", "googlesheets", "mercadopago", "n8n", "pix", "stripe", "whatsapp"].sort(),
    );
  });

  it("lists public metadata including what each connector does not do", () => {
    for (const entry of listConnectors()) {
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.notSupported.length).toBeGreaterThan(0);
    }
  });

  it("returns null for an unknown connector and throws when required", () => {
    expect(getConnector("nope")).toBeNull();
    expect(() => requireConnector("nope")).toThrow(/Unknown connector/);
    expect(() => validateConnectorInput("nope", {})).toThrow(/Unknown connector/);
  });

  it("validates configuration and supports dry-run without executing", () => {
    expect(validateConnectorConfig("n8n", {})).toEqual({
      secretHeader: "x-hookline-secret",
      secretValue: "",
    });
    const result = dryRunConnector("n8n", { event: "demo" }, {}, ctx);
    expect(result.dryRun).toBe(true);
    expect(result.output).toMatchObject({ event: "demo" });
  });

  it("builds through the registry without exposing connector internals", () => {
    const request = buildConnectorRequest("n8n", { event: "demo" }, {}, ctx);
    expect(request.url).toBe("https://sink.test/hook");
  });
});
