import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";

export const n8nInputSchema = z.object({
  event: z.string().min(1),
  data: z.record(z.unknown()).default({}),
});

export const n8nConfigSchema = z.object({
  secretHeader: z.string().min(1).default("x-hookline-secret"),
  secretValue: z.string().optional().default(""),
});

export type N8nInput = z.infer<typeof n8nInputSchema>;
export type N8nConfig = z.infer<typeof n8nConfigSchema>;

export const n8nConnector: ConnectorDefinition = {
  type: "n8n",
  name: "n8n",
  description: "Posts an event payload to an n8n webhook URL.",
  notSupported: [
    "Does not create or manage n8n workflows.",
    "Does not authenticate with n8n beyond an optional shared header.",
  ],
  inputSchema: n8nInputSchema,
  configSchema: n8nConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = n8nInputSchema.parse(rawInput);
    const config = n8nConfigSchema.parse(rawConfig);
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (config.secretValue) headers[config.secretHeader] = config.secretValue;
    return {
      url: ctx.destinationUrl,
      method: "POST",
      headers,
      body: JSON.stringify({ event: input.event, data: input.data, source: "hookline" }),
    };
  },
};
