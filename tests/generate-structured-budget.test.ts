import { describe, expect, it } from "vitest";
import {
  type AttemptLog,
  generateStructured,
  type LlmUnavailableError,
  link,
  rateLimited,
  req,
  silent,
} from "./support/llm-mocks";

describe("generateStructured: timeouts and budget", () => {
  it("moves to the next link on timeout", async () => {
    const primary = link("a", "hang");
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const logs: AttemptLog[] = [];
    const result = await generateStructured([primary, fallback], req, {
      log: (l) => logs.push(l),
      budget: { attemptTimeoutMs: 50, totalMs: 10_000 },
    });
    expect(result.link).toBe("b");
    expect(logs[0]).toMatchObject({ link: "a", errorCode: "TIMEOUT" });
  });

  it("skips the repair and falls back when it would not leave time for the next link", async () => {
    const primary = link("a", "not json", '{"title":"Apple","year":2011}');
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: {
        attemptTimeoutMs: 5_000,
        totalMs: 10_000,
        nextLinkReserveMs: 20_000,
      },
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(1);
  });

  it("a hanging link cannot starve the fallback: time is reserved for the next link", async () => {
    const primary = link("a", "hang");
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: {
        attemptTimeoutMs: 6_000,
        totalMs: 7_000,
        nextLinkReserveMs: 3_500,
      },
    });
    expect(result.link).toBe("b");
    expect(fallback.calls()).toBe(1);
  });

  it("uses whole-millisecond timeouts (fractional ones are rejected by the SDK)", async () => {
    const primary = link("a", rateLimited);
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: { attemptTimeoutMs: 40_000, totalMs: 10_000.5 },
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(1);
  });

  it("honours a per-link timeout: a hanging fast provider fails over quickly", async () => {
    const primary = { ...link("a", "hang"), attemptTimeoutMs: 50 };
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const started = performance.now();
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
    });
    expect(result.link).toBe("b");
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("repairs on the last link when there is time (no reserve needed)", async () => {
    const primary = link("a", rateLimited);
    const last = link("b", "not json", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, last], req, {
      log: silent,
      budget: {
        attemptTimeoutMs: 5_000,
        totalMs: 10_000,
        nextLinkReserveMs: 20_000,
      },
    });
    expect(result.link).toBe("b");
    expect(last.calls()).toBe(2);
  });

  it("does not start a new attempt when a slow link used up the total budget", async () => {
    const primary = link("a", "hang");
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const error = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: { attemptTimeoutMs: 3_200, totalMs: 4_000 },
    }).catch((e: unknown) => e);
    expect((error as LlmUnavailableError).code).toBe("BUDGET_EXHAUSTED");
    expect(primary.calls()).toBe(1);
    expect(fallback.calls()).toBe(0);
  });
});
