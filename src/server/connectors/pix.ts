import { z } from "zod";
import type { ConnectorDefinition } from "./types.js";

const txidRe = /^[A-Za-z0-9]{1,25}$/;

export const pixInputSchema = z.object({
  key: z.string().min(1).max(77),
  merchantName: z.string().min(1).max(25),
  merchantCity: z.string().min(1).max(15),
  amount: z.number().positive().max(9999999.99),
  txid: z.string().regex(txidRe).default("HOOKLINE"),
  description: z.string().max(50).optional().default(""),
});

export const pixConfigSchema = z.object({
  currency: z.literal("986").default("986"),
  countryCode: z.literal("BR").default("BR"),
});

export type PixInput = z.infer<typeof pixInputSchema>;
export type PixConfig = z.infer<typeof pixConfigSchema>;

function emv(id: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  // CRC16-CCITT (poly 0x1021, init 0xFFFF), as used by PIX BR Code
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) crc = ((crc << 1) ^ 0x1021) & 0xffff;
      else crc = (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildPixBrCode(input: PixInput): string {
  const gui = emv("00", "br.gov.bcb.pix");
  const key = emv("01", input.key);
  const desc = input.description ? emv("02", input.description) : "";
  const mai = emv("26", gui + key + desc);

  const payload =
    emv("00", "01") + // Payload Format Indicator
    emv("01", "12") + // Point of Initiation Method (dynamic-like not required; 12 static reusable, 11 single) - use 12
    mai +
    emv("52", "0000") +
    emv("53", "986") +
    emv("54", input.amount.toFixed(2)) +
    emv("58", "BR") +
    emv("59", input.merchantName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().slice(0, 25)) +
    emv("60", input.merchantCity.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().slice(0, 15)) +
    emv("62", emv("05", input.txid)) +
    "6304";

  const crc = crc16Ccitt(payload);
  return payload + crc;
}

export function validatePixBrCode(code: string): boolean {
  if (code.length < 20) return false;
  const body = code.slice(0, -4);
  const crc = code.slice(-4);
  return crc16Ccitt(body) === crc;
}

export const pixConnector: ConnectorDefinition<PixInput, PixConfig> = {
  type: "pix",
  name: "Pix",
  description: "Generates a static Pix BR Code (copy-paste) with CRC16.",
  notSupported: [
    "Does not create real Pix charges at a PSP.",
    "Does not confirm payment or reconciliation.",
    "Static BR Code only (no dynamic Cob).",
  ],
  inputSchema: pixInputSchema,
  configSchema: pixConfigSchema,
  buildRequest(input) {
    const brcode = buildPixBrCode(input);
    // "Execution" for Pix means producing the artifact; we POST the generated charge to a configured sink (local test) as a record.
    const body = JSON.stringify({
      type: "pix.charge.generated",
      brcode,
      amount: input.amount,
      txid: input.txid,
      key: input.key,
    });
    return {
      url: "https://pix.local/charges",
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    };
  },
  dryRunResult(input) {
    const brcode = buildPixBrCode(input);
    return { ok: true, dryRun: true, output: { brcode, valid: validatePixBrCode(brcode) } };
  },
};
