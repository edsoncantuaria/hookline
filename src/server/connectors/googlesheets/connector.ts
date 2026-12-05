import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";
import { redactAuthorization } from "../types.js";

export const googleSheetsInputSchema = z.object({
  spreadsheetId: z.string().min(1),
  range: z.string().min(1).default("Sheet1!A1"),
  values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
});

export const googleSheetsConfigSchema = z.object({
  accessToken: z.string().min(1).default("sandbox-token"),
  apiBaseUrl: z.string().url().default("https://sheets.googleapis.com"),
});

export type GoogleSheetsInput = z.infer<typeof googleSheetsInputSchema>;
export type GoogleSheetsConfig = z.infer<typeof googleSheetsConfigSchema>;

export const googleSheetsConnector: ConnectorDefinition = {
  type: "googlesheets",
  name: "Google Sheets",
  description: "Appends rows to a spreadsheet via the Sheets API body format.",
  notSupported: [
    "Does not create spreadsheets.",
    "Does not manage OAuth tokens.",
    "No formula evaluation beyond what Sheets does.",
  ],
  inputSchema: googleSheetsInputSchema,
  configSchema: googleSheetsConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = googleSheetsInputSchema.parse(rawInput);
    const config = googleSheetsConfigSchema.parse(rawConfig);
    const encodedRange = encodeURIComponent(input.range);
    const base =
      ctx.destinationUrl ||
      `${config.apiBaseUrl.replace(/\/$/, "")}/v4/spreadsheets/${encodeURIComponent(input.spreadsheetId)}/values/${encodedRange}:append?valueInputOption=USER_ENTERED`;
    return {
      url: base,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify({
        range: input.range,
        majorDimension: "ROWS",
        values: input.values,
      }),
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const request = googleSheetsConnector.buildRequest(rawInput, rawConfig, ctx);
    return { ok: true, dryRun: true, request: redactAuthorization(request), output: JSON.parse(request.body) };
  },
};
