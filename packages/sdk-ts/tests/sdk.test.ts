import { describe, it, expect, vi } from "vitest";
import { signWebhook, verifyWebhookSignature, HooklineClient } from "../src/index.js";

const OFFICIAL_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const OFFICIAL_MSG_ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const OFFICIAL_TIMESTAMP = 1614265330;
const OFFICIAL_PAYLOAD = '{"test": 2432232314}';
const OFFICIAL_SIGNATURE = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";

describe("sdk-ts", () => {
  it("reproduces official Standard Webhooks test vector", () => {
    const sig = signWebhook(OFFICIAL_SECRET, {
      msgId: OFFICIAL_MSG_ID,
      timestamp: OFFICIAL_TIMESTAMP,
      payload: OFFICIAL_PAYLOAD,
    });
    expect(sig).toBe(OFFICIAL_SIGNATURE);
  });

  it("verifies official vector and rejects tampered payload", () => {
    const ok = verifyWebhookSignature(
      [OFFICIAL_SECRET],
      { msgId: OFFICIAL_MSG_ID, timestamp: OFFICIAL_TIMESTAMP, payload: OFFICIAL_PAYLOAD },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP },
    );
    expect(ok).toBe(true);
    const bad = verifyWebhookSignature(
      [OFFICIAL_SECRET],
      { msgId: OFFICIAL_MSG_ID, timestamp: OFFICIAL_TIMESTAMP, payload: '{"test":0}' },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP },
    );
    expect(bad).toBe(false);
  });

  it("sends event with idempotency key", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "msg_1", event_type: "invoice.paid", deduped: false, delivery_ids: [1] }), {
          status: 201,
          headers: { "content-type": "application/json" },
        }),
    );
    const client = new HooklineClient({
      baseUrl: "http://localhost:3000",
      apiKey: "hk_test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.sendMessage({
      applicationUid: "app_1",
      eventType: "invoice.paid",
      payload: { ok: true },
      idempotencyKey: "k1",
    });
    expect(res.id).toBe("msg_1");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:3000/v1/messages");
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("k1");
  });
});
