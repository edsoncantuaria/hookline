import crypto from "node:crypto";

export const WEBHOOK_ID_HEADER = "webhook-id";
export const WEBHOOK_TIMESTAMP_HEADER = "webhook-timestamp";
export const WEBHOOK_SIGNATURE_HEADER = "webhook-signature";
export const DEFAULT_TOLERANCE_SECONDS = 300;

export interface WebhookSignatureParts {
  msgId: string;
  timestamp: number;
  payload: string;
}

export function parseWebhookSecret(secret: string): Buffer {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length === 0) throw new Error("Invalid webhook secret");
  return bytes;
}

export function makeWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString("base64")}`;
}

function signBytes(secretBytes: Buffer, content: string): string {
  return crypto.createHmac("sha256", secretBytes).update(content).digest("base64");
}

export function buildSignatureContent(msgId: string, timestamp: number | string, payload: string): string {
  return `${msgId}.${timestamp}.${payload}`;
}

export function signPayload(secret: string, parts: WebhookSignatureParts): string {
  const secretBytes = parseWebhookSecret(secret);
  const content = buildSignatureContent(parts.msgId, parts.timestamp, parts.payload);
  const sig = signBytes(secretBytes, content);
  return `v1,${sig}`;
}

export function makeSignatureHeader(secret: string, parts: WebhookSignatureParts): string {
  return signPayload(secret, parts);
}

export interface VerifyOptions {
  toleranceSeconds?: number;
  nowSeconds?: number;
}

export function verifySignature(
  secrets: string[],
  parts: WebhookSignatureParts,
  signatureHeader: string,
  options: VerifyOptions = {},
): boolean {
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(parts.timestamp)) return false;
  if (Math.abs(now - parts.timestamp) > tolerance) return false;
  if (!parts.msgId || parts.msgId.includes(" ")) return false;

  const candidates = signatureHeader
    .split(" ")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [version, sig] = entry.split(",", 2);
      return { version, sig: sig ?? "" };
    })
    .filter((e) => e.version === "v1" && e.sig.length > 0);

  if (candidates.length === 0) return false;

  const content = buildSignatureContent(parts.msgId, parts.timestamp, parts.payload);
  for (const secret of secrets) {
    let secretBytes: Buffer;
    try {
      secretBytes = parseWebhookSecret(secret);
    } catch {
      continue;
    }
    const expected = signBytes(secretBytes, content);
    const expectedBuf = Buffer.from(expected);
    for (const cand of candidates) {
      const candBuf = Buffer.from(cand.sig);
      if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
        return true;
      }
    }
  }
  return false;
}

export function buildWebhookHeaders(
  secret: string,
  msgId: string,
  timestamp: number,
  payload: string,
): Record<string, string> {
  const signature = signPayload(secret, { msgId, timestamp, payload });
  return {
    [WEBHOOK_ID_HEADER]: msgId,
    [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
    [WEBHOOK_SIGNATURE_HEADER]: signature,
    "content-type": "application/json",
    "user-agent": "Hookline/0.1.0",
  };
}
