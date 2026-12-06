import { ApiError } from "@/server/http/api";
import type { RateLimiter } from "@/server/repositories/rate-limits";

export function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function secondsUntilNextUtcDay(now: Date): number {
  const next = utcDayStart(now).getTime() + 86_400_000;
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

export function createDailyLlmBudget(
  limiter: RateLimiter,
  limit: number,
  key = "llm:global",
  now: () => Date = () => new Date(),
) {
  return async function spend(): Promise<void> {
    const at = now();
    const used = await limiter.consume(key, utcDayStart(at));
    if (used > limit) {
      throw new ApiError(
        429,
        "DAILY_LIMIT",
        "The demo has used up today's AI budget. Please come back tomorrow.",
        false,
        { retryAfterSeconds: secondsUntilNextUtcDay(at) },
      );
    }
  };
}
