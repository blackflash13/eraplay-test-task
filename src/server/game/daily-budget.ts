import { ApiError } from "@/server/http/api";
export type CountingLimiter = {
  consume(key: string, windowStart: Date): Promise<number>;
  prune?(before: Date): Promise<void>;
};

export function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function secondsUntilNextUtcDay(now: Date): number {
  const next = utcDayStart(now).getTime() + 86_400_000;
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

export type DailyLimits = { global: number; perClient: number };

export function createDailyLlmBudget(
  limiter: CountingLimiter,
  limits: DailyLimits,
  options: {
    globalKey?: string;
    now?: () => Date;
    defer?: (task: Promise<unknown>) => void;
  } = {},
) {
  const globalKey = options.globalKey ?? "llm:global";
  const now = options.now ?? (() => new Date());

  return async function spend(clientKey?: string): Promise<void> {
    const at = now();
    const window = utcDayStart(at);
    const retryAfterSeconds = secondsUntilNextUtcDay(at);
    if (clientKey) {
      const usedByClient = await limiter.consume(
        `${globalKey}:${clientKey}`,
        window,
      );
      if (usedByClient > limits.perClient) {
        throw new ApiError(
          429,
          "CLIENT_DAILY_LIMIT",
          "You have played a lot today. Please come back tomorrow.",
          false,
          { retryAfterSeconds },
        );
      }
    }
    const used = await limiter.consume(globalKey, window);
    if (used === 1) {
      const task = limiter
        .prune?.(new Date(window.getTime() - 2 * 86_400_000))
        .catch(() => undefined);
      if (task) options.defer?.(task);
    }
    if (used > limits.global) {
      throw new ApiError(
        429,
        "DAILY_LIMIT",
        "The demo has used up today's AI budget. Please come back tomorrow.",
        false,
        { retryAfterSeconds },
      );
    }
  };
}
