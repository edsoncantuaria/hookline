import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhookSignature } from "../src/index.js";

interface Vector {
  name: string;
  msgId: string;
  timestamp: number;
  payload: string;
  signature: string;
  nowSeconds: number;
  valid: boolean;
}

const vectors = JSON.parse(readFileSync(new URL("../../../test-vectors.json", import.meta.url), "utf8")) as {
  secret: string;
  previousSecret: string;
  vectors: Vector[];
};

describe("shared webhook test vectors (sdk-ts)", () => {
  for (const vector of vectors.vectors) {
    it(`sdk-ts: ${vector.name}`, () => {
      const parts = { msgId: vector.msgId, timestamp: vector.timestamp, payload: vector.payload };
      expect(verifyWebhookSignature([vectors.secret], parts, vector.signature, { nowSeconds: vector.nowSeconds })).toBe(
        vector.valid,
      );
    });
  }

  it("sdk-ts: signs the first vector exactly", () => {
    const first = vectors.vectors[0];
    if (!first) throw new Error("missing first vector");
    expect(
      signWebhook(vectors.secret, { msgId: first.msgId, timestamp: first.timestamp, payload: first.payload }),
    ).toBe(first.signature);
  });
});
