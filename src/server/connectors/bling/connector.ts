import { z } from "zod";
import type { ConnectorDefinition } from "../types.js";
import { redactAuthorization } from "../types.js";

export const blingInputSchema = z.object({
  numero: z.string().min(1).max(50),
  cliente: z.object({
    nome: z.string().min(1).max(120),
    email: z.string().email().optional(),
  }),
  itens: z
    .array(
      z.object({
        codigo: z.string().min(1).max(60),
        descricao: z.string().min(1).max(120),
        quantidade: z.number().positive(),
        valor: z.number().positive(),
      }),
    )
    .min(1),
});

export const blingConfigSchema = z.object({
  apiBaseUrl: z.string().url().default("https://www.bling.com.br/Api/v3"),
  accessToken: z.string().min(1).default("sandbox-token"),
});

export type BlingInput = z.infer<typeof blingInputSchema>;
export type BlingConfig = z.infer<typeof blingConfigSchema>;

export function buildBlingOrderPayload(input: BlingInput) {
  return {
    numero: input.numero,
    data: new Date().toISOString().slice(0, 10),
    contato: {
      nome: input.cliente.nome,
      email: input.cliente.email,
    },
    itens: input.itens.map((item) => ({
      codigo: item.codigo,
      descricao: item.descricao,
      quantidade: item.quantidade,
      valor: item.valor,
    })),
  };
}

export const blingConnector: ConnectorDefinition = {
  type: "bling",
  name: "Bling",
  description: "Transforms an order event into a Bling integration payload (sandbox).",
  notSupported: [
    "Does not call real Bling in demo.",
    "Does not sync stock or invoices.",
    "No OAuth flow.",
  ],
  inputSchema: blingInputSchema,
  configSchema: blingConfigSchema,
  buildRequest(rawInput, rawConfig, ctx) {
    const input = blingInputSchema.parse(rawInput);
    const config = blingConfigSchema.parse(rawConfig);
    return {
      url: ctx.destinationUrl || `${config.apiBaseUrl.replace(/\/$/, "")}/pedidos/vendas`,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify(buildBlingOrderPayload(input)),
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const request = blingConnector.buildRequest(rawInput, rawConfig, ctx);
    return { ok: true, dryRun: true, request: redactAuthorization(request), output: JSON.parse(request.body) };
  },
};
