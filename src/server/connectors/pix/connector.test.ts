import { describe, it, expect } from "vitest";
import { validateConnectorInput } from "../registry.js";
import { buildPixBrCode, validatePixBrCode } from "./connector.js";

const input = {
  key: "test@example.com",
  merchantName: "Hookline Demo",
  merchantCity: "Sao Paulo",
  amount: 10.5,
  txid: "HOOKLINE1",
  description: "",
};

describe("pix connector", () => {
  it("generates a valid BR Code with CRC16", () => {
    const code = buildPixBrCode(input);
    expect(code).toContain("br.gov.bcb.pix");
    expect(validatePixBrCode(code)).toBe(true);
  });

  it("rejects a tampered BR Code", () => {
    const code = buildPixBrCode(input);
    const tampered = code.slice(0, -1) + (code.endsWith("0") ? "1" : "0");
    expect(validatePixBrCode(tampered)).toBe(false);
  });

  it("normalizes accents in merchant fields", () => {
    const code = buildPixBrCode({ ...input, merchantName: "São Paulo" });
    expect(code).toContain("SAO PAULO");
  });

  it("rejects a non-positive amount", () => {
    expect(() => validateConnectorInput("pix", { ...input, amount: 0 })).toThrow();
  });

  it("rejects a txid with punctuation", () => {
    expect(() => validateConnectorInput("pix", { ...input, txid: "abc-123" })).toThrow();
  });
});
