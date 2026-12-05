import crypto from "node:crypto";

export interface HooklineClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface SendMessageInput {
  applicationUid: string;
  eventType: string;
  payload: unknown;
  idempotencyKey?: string;
}

export interface SendMessageResult {
  id: string;
  event_type: string;
  deduped: boolean;
  delivery_ids: number[];
}

export class HooklineClient {
  private baseUrl: string;
  private apiKey: string;
  private fetchImpl: typeof fetch;

  constructor(opts: HooklineClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...(input.idempotencyKey ? { "idempotency-key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        application_uid: input.applicationUid,
        event_type: input.eventType,
        payload: input.payload,
      }),
    });
    const data = (await res.json()) as SendMessageResult & { message?: string; error?: string };
    if (!res.ok) {
      throw new Error(data.message ?? data.error ?? `HTTP ${res.status}`);
    }
    return data;
  }
}

export interface WebhookParts {
  msgId: string;
  timestamp: number;
  payload: string;
}

export function parseWebhookSecret(secret: string): Uint8Array {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  return new Uint8Array(Buffer.from(raw, "base64"));
}

export function signWebhook(secret: string, parts: WebhookParts): string {
  const key = parseWebhookSecret(secret);
  const content = `${parts.msgId}.${parts.timestamp}.${parts.payload}`;
  const sig = crypto.createHmac("sha256", Buffer.from(key)).update(content).digest("base64");
  return `v1,${sig}`;
}

export function verifyWebhookSignature(
  secrets: string[],
  parts: WebhookParts,
  signatureHeader: string,
  options: { toleranceSeconds?: number; nowSeconds?: number } = {},
): boolean {
  const tolerance = options.toleranceSeconds ?? 300;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(parts.timestamp)) return false;
  if (Math.abs(now - parts.timestamp) > tolerance) return false;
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
  const content = `${parts.msgId}.${parts.timestamp}.${parts.payload}`;
  for (const secret of secrets) {
    let key: Uint8Array;
    try {
      key = parseWebhookSecret(secret);
    } catch {
      continue;
    }
    const expected = crypto.createHmac("sha256", Buffer.from(key)).update(content).digest("base64");
    const expectedBuf = Buffer.from(expected);
    for (const cand of candidates) {
      const candBuf = Buffer.from(cand.sig);
      if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) return true;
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
  return {
    "webhook-id": msgId,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": signWebhook(secret, { msgId, timestamp, payload }),
    "content-type": "application/json",
  };
}
