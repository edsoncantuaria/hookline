import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";
import { redactAuthorization } from "../types.js";

const e164 = /^\+[1-9]\d{7,14}$/;
const templateName = /^[a-z0-9_]+$/;

export const whatsappInputSchema = z.object({
  to: z.string().regex(e164, "to must be E.164, e.g. +5511999999999"),
  template: z.string().min(1).max(512).regex(templateName, "template must be lowercase snake_case"),
  language: z.string().min(2).max(10).default("pt_BR"),
  components: z.array(z.record(z.unknown())).default([]),
});

export const whatsappConfigSchema = z.object({
  phoneNumberId: z.string().min(1).default("PHONE_NUMBER_ID"),
  accessToken: z.string().min(1).default("sandbox-token"),
  apiBaseUrl: z.string().url().default("https://graph.facebook.com/v20.0"),
});

export type WhatsappInput = z.infer<typeof whatsappInputSchema>;
export type WhatsappConfig = z.infer<typeof whatsappConfigSchema>;

export const whatsappConnector: ConnectorDefinition = {
  type: "whatsapp",
  name: "WhatsApp (Cloud API)",
  description: "Builds a WhatsApp Cloud API template message payload.",
  notSupported: [
    "Does not send real WhatsApp messages in demo.",
    "Does not manage WABA templates or approvals.",
    "Does not receive inbound messages.",
  ],
  inputSchema: whatsappInputSchema,
  configSchema: whatsappConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = whatsappInputSchema.parse(rawInput);
    const config = whatsappConfigSchema.parse(rawConfig);
    const body = {
      messaging_product: "whatsapp",
      to: input.to,
      type: "template",
      template: {
        name: input.template,
        language: { code: input.language },
        components: input.components,
      },
    };
    const base =
      ctx.destinationUrl || `${config.apiBaseUrl.replace(/\/$/, "")}/${config.phoneNumberId}/messages`;
    return {
      url: base,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify(body),
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const request = whatsappConnector.buildRequest(rawInput, rawConfig, ctx);
    return {
      ok: true,
      dryRun: true,
      request: redactAuthorization(request),
      output: JSON.parse(request.body),
    };
  },
};
