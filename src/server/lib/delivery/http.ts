import { MAX_RESPONSE_BYTES, type SendResult } from "./types.js";

export function truncateUtf8(value: string, maxBytes: number): string {
  const buf = Buffer.from(value, "utf8");
  if (buf.length <= maxBytes) return value;
  return buf.subarray(0, maxBytes).toString("utf8");
}

export async function defaultHttpSender(input: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<SendResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  try {
    const res = await fetch(input.url, {
      method: "POST",
      headers: input.headers,
      body: input.body,
      redirect: "manual",
      signal: controller.signal,
    });
    // Redirects are treated as failures: 3xx never reaches the 2xx branch.
    const text = await res.text().catch(() => "");
    return {
      ok: res.status >= 200 && res.status < 300,
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      responseBody: truncateUtf8(text, MAX_RESPONSE_BYTES),
      error: null,
      finalUrl: input.url,
      requestHeaders: input.headers,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      responseBody: "",
      error: message.includes("aborted") ? "timeout" : message,
      finalUrl: input.url,
      requestHeaders: input.headers,
    };
  } finally {
    clearTimeout(timer);
  }
}
