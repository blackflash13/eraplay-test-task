import { describe, expect, it } from "vitest";
import {
  createDailyLlmBudget,
  secondsUntilNextUtcDay,
  utcDayStart,
} from "@/server/game/daily-budget";
import { ApiError, toErrorResponse } from "@/server/http/api";

describe("daily LLM budget", () => {
  it("windows by UTC day and counts down to the next one", () => {
    const late = new Date("2026-12-07T23:59:59.999Z");
    expect(utcDayStart(late).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(secondsUntilNextUtcDay(late)).toBe(1);
    const midnight = new Date("2026-12-08T00:00:00.000Z");
    expect(utcDayStart(midnight).toISOString()).toBe(
      "2026-12-08T00:00:00.000Z",
    );
    expect(secondsUntilNextUtcDay(midnight)).toBe(86_400);
  });

  it("allows up to the limit, then refuses with retryAfterSeconds", async () => {
    let count = 0;
    const limiter = { consume: async () => ++count };
    const spend = createDailyLlmBudget(
      limiter,
      2,
      "k",
      () => new Date("2026-12-07T12:00:00Z"),
    );
    await spend();
    await spend();
    const error = await spend().catch((e: unknown) => e);
    expect((error as ApiError).code).toBe("DAILY_LIMIT");
    expect((error as ApiError).details.retryAfterSeconds).toBe(43_200);
  });

  it("sends Retry-After on the error response", () => {
    const response = toErrorResponse(
      new ApiError(429, "DAILY_LIMIT", "x", false, { retryAfterSeconds: 60 }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });
});
