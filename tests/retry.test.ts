import { describe, it, expect } from "vitest";
import {
  computeNextAttemptAt,
  DEFAULT_RETRY_POLICY,
  shouldDisableForFailureStreak,
  type Clock,
} from "../src/server/lib/retry.js";

function fixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

describe("retry policy", () => {
  it("computes backoff with jitter using injected clock", () => {
    const clock = fixedClock("2026-01-01T00:00:00.000Z");
    const random = () => 0.5; // zero jitter (0.5*2-1 = 0)
    const next = computeNextAttemptAt(1, DEFAULT_RETRY_POLICY, clock, random);
    expect(next?.toISOString()).toBe("2026-01-01T00:00:05.000Z");

    const next2 = computeNextAttemptAt(2, DEFAULT_RETRY_POLICY, clock, random);
    expect(next2?.toISOString()).toBe("2026-01-01T00:05:00.000Z");

    const next3 = computeNextAttemptAt(3, DEFAULT_RETRY_POLICY, clock, random);
    expect(next3?.toISOString()).toBe("2026-01-01T00:30:00.000Z");
  });

  it("applies jitter within bounds", () => {
    const clock = fixedClock("2026-01-01T00:00:00.000Z");
    const low = computeNextAttemptAt(1, { ...DEFAULT_RETRY_POLICY, jitterRatio: 0.2 }, clock, () => 0);
    const high = computeNextAttemptAt(1, { ...DEFAULT_RETRY_POLICY, jitterRatio: 0.2 }, clock, () => 1);
    expect(low?.toISOString()).toBe("2026-01-01T00:00:04.000Z");
    expect(high?.toISOString()).toBe("2026-01-01T00:00:06.000Z");
  });

  it("returns null after max attempts", () => {
    const clock = fixedClock("2026-01-01T00:00:00.000Z");
    const next = computeNextAttemptAt(8, DEFAULT_RETRY_POLICY, clock, () => 0.5);
    expect(next).toBeNull();
  });

  it("disables after 5 consecutive-failure days", () => {
    const now = new Date("2026-01-06T00:00:00.000Z");
    expect(shouldDisableForFailureStreak("2026-01-01T00:00:00.000Z", now)).toBe(true);
    expect(shouldDisableForFailureStreak("2026-01-02T00:00:00.000Z", now)).toBe(false);
    expect(shouldDisableForFailureStreak(null, now)).toBe(false);
  });
});
