export interface RetryPolicy {
  maxAttempts: number;
  delaysMs: number[];
  jitterRatio: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 8,
  // Delays before retry attempts 2..9. The spec lists 8 delays for 8 retries.
  delaysMs: [
    5_000,       // 5 s
    5 * 60_000,  // 5 min
    30 * 60_000, // 30 min
    2 * 3_600_000, // 2 h
    5 * 3_600_000, // 5 h
    10 * 3_600_000, // 10 h
    10 * 3_600_000, // 10 h
    24 * 3_600_000, // 24 h
  ],
  jitterRatio: 0.2,
};

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function computeNextAttemptAt(
  attemptNumber: number,
  policy: RetryPolicy,
  clock: Clock,
  random: () => number = Math.random,
): Date | null {
  // attemptNumber is the attempt that just failed (1-based)
  if (attemptNumber >= policy.maxAttempts) return null;
  const idx = Math.min(attemptNumber - 1, policy.delaysMs.length - 1);
  const base = policy.delaysMs[idx] ?? policy.delaysMs[policy.delaysMs.length - 1] ?? 5_000;
  const jitter = base * policy.jitterRatio * (random() * 2 - 1); // +/- ratio
  const delay = Math.max(0, Math.round(base + jitter));
  return new Date(clock.now().getTime() + delay);
}

export function shouldDisableForFailureStreak(firstFailureAt: string | null, now: Date): boolean {
  if (!firstFailureAt) return false;
  const firstMs = new Date(firstFailureAt).getTime();
  if (!Number.isFinite(firstMs)) return false;
  const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
  return now.getTime() - firstMs >= fiveDaysMs;
}
