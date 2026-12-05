import { describe, it, expect } from "vitest";
import { buildConnectorRequest, validateConnectorInput } from "../registry.js";
import { googleSheetsConnector } from "./connector.js";

describe("googlesheets connector", () => {
  it("builds the exact append body", () => {
    const request = buildConnectorRequest(
      "googlesheets",
      { spreadsheetId: "S1", range: "Sheet1!A1", values: [["a", 1, true]] },
      { accessToken: "tok", apiBaseUrl: "https://sheets.test" },
      { dryRun: false, now: new Date(), destinationUrl: "" },
    );
    const body = JSON.parse(request.body) as {
      range: string;
      majorDimension: string;
      values: unknown[][];
    };
    expect(body.range).toBe("Sheet1!A1");
    expect(body.majorDimension).toBe("ROWS");
    expect(body.values).toEqual([["a", 1, true]]);
    expect(request.url).toContain("/v4/spreadsheets/S1/values/Sheet1!A1:append");
  });

  it("rejects an empty values matrix", () => {
    expect(() =>
      validateConnectorInput("googlesheets", { spreadsheetId: "S1", values: [] }),
    ).toThrow();
  });

  it("redacts the token in dry-run", () => {
    const result = googleSheetsConnector.dryRunResult?.(
      { spreadsheetId: "S1", values: [["a"]] },
      { accessToken: "tok" },
      { dryRun: true, now: new Date(), destinationUrl: "" },
    );
    expect(result?.request?.headers.authorization).toBe("Bearer [redacted]");
  });
});
