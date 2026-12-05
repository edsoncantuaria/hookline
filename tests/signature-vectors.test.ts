import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { signPayload, verifySignature } from "../src/server/lib/webhook-signature.js";

interface Vector {
  name: string;
  msgId: string;
  timestamp: number;
  payload: string;
  signature: string;
  nowSeconds: number;
  valid: boolean;
}

const vectors = JSON.parse(readFileSync(new URL("../test-vectors.json", import.meta.url), "utf8")) as {
  secret: string;
  previousSecret: string;
  vectors: Vector[];
};

describe("shared webhook test vectors", () => {
  for (const vector of vectors.vectors) {
    it(`server: ${vector.name}`, () => {
      const parts = { msgId: vector.msgId, timestamp: vector.timestamp, payload: vector.payload };
      expect(verifySignature([vectors.secret], parts, vector.signature, { nowSeconds: vector.nowSeconds })).toBe(
        vector.valid,
      );
    });
  }

  it("server: signs the first vector exactly", () => {
    const first = vectors.vectors[0];
    if (!first) throw new Error("missing first vector");
    const signature = signPayload(vectors.secret, {
      msgId: first.msgId,
      timestamp: first.timestamp,
      payload: first.payload,
    });
    expect(signature).toBe(first.signature);
  });

  it("server: accepts a previous secret during rotation", () => {
    const first = vectors.vectors[0];
    if (!first) throw new Error("missing first vector");
    const parts = { msgId: first.msgId, timestamp: first.timestamp, payload: first.payload };
    expect(
      verifySignature([vectors.previousSecret, vectors.secret], parts, first.signature, {
        nowSeconds: first.nowSeconds,
      }),
    ).toBe(true);
    expect(verifySignature([vectors.previousSecret], parts, first.signature, { nowSeconds: first.nowSeconds })).toBe(
      false,
    );
  });
});
