import { describe, it, expect } from "vitest";
import {
  signPayload,
  verifySignature,
  buildWebhookHeaders,
  makeWebhookSecret,
} from "../src/server/lib/webhook-signature.js";

const OFFICIAL_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const OFFICIAL_MSG_ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const OFFICIAL_TIMESTAMP = 1614265330;
const OFFICIAL_PAYLOAD = '{"test": 2432232314}';
const OFFICIAL_SIGNATURE = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";

describe("webhook signature (Standard Webhooks)", () => {
  it("reproduces the official test vector", () => {
    const sig = signPayload(OFFICIAL_SECRET, {
      msgId: OFFICIAL_MSG_ID,
      timestamp: OFFICIAL_TIMESTAMP,
      payload: OFFICIAL_PAYLOAD,
    });
    expect(sig).toBe(OFFICIAL_SIGNATURE);
  });

  it("verifies the official test vector", () => {
    const ok = verifySignature(
      [OFFICIAL_SECRET],
      {
        msgId: OFFICIAL_MSG_ID,
        timestamp: OFFICIAL_TIMESTAMP,
        payload: OFFICIAL_PAYLOAD,
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP, toleranceSeconds: 300 },
    );
    expect(ok).toBe(true);
  });

  it("rejects altered payload", () => {
    const ok = verifySignature(
      [OFFICIAL_SECRET],
      {
        msgId: OFFICIAL_MSG_ID,
        timestamp: OFFICIAL_TIMESTAMP,
        payload: '{"test": 2432232315}',
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP, toleranceSeconds: 300 },
    );
    expect(ok).toBe(false);
  });

  it("rejects altered message id (repeated/different id)", () => {
    const ok = verifySignature(
      [OFFICIAL_SECRET],
      {
        msgId: "msg_other",
        timestamp: OFFICIAL_TIMESTAMP,
        payload: OFFICIAL_PAYLOAD,
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP, toleranceSeconds: 300 },
    );
    expect(ok).toBe(false);
  });

  it("enforces timestamp tolerance (5 minutes)", () => {
    const tooOld = OFFICIAL_TIMESTAMP + 301;
    const ok = verifySignature(
      [OFFICIAL_SECRET],
      {
        msgId: OFFICIAL_MSG_ID,
        timestamp: OFFICIAL_TIMESTAMP,
        payload: OFFICIAL_PAYLOAD,
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: tooOld, toleranceSeconds: 300 },
    );
    expect(ok).toBe(false);

    const within = OFFICIAL_TIMESTAMP + 300;
    const ok2 = verifySignature(
      [OFFICIAL_SECRET],
      {
        msgId: OFFICIAL_MSG_ID,
        timestamp: OFFICIAL_TIMESTAMP,
        payload: OFFICIAL_PAYLOAD,
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: within, toleranceSeconds: 300 },
    );
    expect(ok2).toBe(true);
  });

  it("accepts rotation with two valid secrets", () => {
    const oldSecret = OFFICIAL_SECRET;
    const newSecret = makeWebhookSecret();
    // signature made with old secret should still verify when old is in list
    const ok = verifySignature(
      [newSecret, oldSecret],
      {
        msgId: OFFICIAL_MSG_ID,
        timestamp: OFFICIAL_TIMESTAMP,
        payload: OFFICIAL_PAYLOAD,
      },
      OFFICIAL_SIGNATURE,
      { nowSeconds: OFFICIAL_TIMESTAMP, toleranceSeconds: 300 },
    );
    expect(ok).toBe(true);
  });

  it("builds the required headers", () => {
    const headers = buildWebhookHeaders(OFFICIAL_SECRET, OFFICIAL_MSG_ID, OFFICIAL_TIMESTAMP, OFFICIAL_PAYLOAD);
    expect(headers["webhook-id"]).toBe(OFFICIAL_MSG_ID);
    expect(headers["webhook-timestamp"]).toBe(String(OFFICIAL_TIMESTAMP));
    expect(headers["webhook-signature"]).toBe(OFFICIAL_SIGNATURE);
  });
});
