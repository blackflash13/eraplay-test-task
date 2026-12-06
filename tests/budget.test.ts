import { beforeEach, describe, expect, it, vi } from "vitest";

const deadline = vi.fn<() => Date | undefined>();
vi.mock("@vercel/functions", () => ({ getDeadline: () => deadline() }));

const { requestBudget } = await import("@/server/llm-providers/budget");

describe("requestBudget", () => {
  beforeEach(() => deadline.mockReset());

  it("off Vercel: derives from request start + maxDuration, capped at the default", () => {
    deadline.mockReturnValue(undefined);
    const start = 1_000_000;
    expect(requestBudget(start, 60_000, start).totalMs).toBe(45_000);
    // 20 s already spent before the LLM: 60 - 20 - 6 s write reserve = 34 s
    expect(requestBudget(start, 60_000, start + 20_000).totalMs).toBe(34_000);
  });

  it("uses the real Vercel deadline when present", () => {
    const now = 5_000_000;
    deadline.mockReturnValue(new Date(now + 30_000));
    expect(requestBudget(now - 1, 60_000, now).totalMs).toBe(24_000);
  });

  it("returns zero (no attempt, BUDGET_EXHAUSTED) when the deadline has passed", () => {
    const now = 5_000_000;
    deadline.mockReturnValue(new Date(now - 1_000));
    expect(requestBudget(now - 70_000, 60_000, now).totalMs).toBe(0);
  });
});
