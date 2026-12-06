import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type AttemptLog,
  generateStructured,
  type LlmLink,
  LlmUnavailableError,
} from "@/core/llm/generate-structured";

const schema = z.object({ title: z.string().min(3), year: z.number().int() });

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

type Finish = "stop" | "length" | "content-filter";

const textResponse = (text: string, finish: Finish = "stop") => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: finish, raw: undefined },
  usage,
  warnings: [],
});

type DoGenerate = ConstructorParameters<
  typeof MockLanguageModelV4
>[0] extends infer O
  ? O extends { doGenerate?: infer D }
    ? D
    : never
  : never;

/** A link whose model returns the given responses in order (functions may throw). */
function link(
  id: string,
  ...steps: Array<
    string | (() => never) | "hang" | { text: string; finish: Finish }
  >
): LlmLink & { calls: () => number; prompts: string[] } {
  let call = 0;
  const prompts: string[] = [];
  const doGenerate = (async (options: {
    abortSignal?: AbortSignal;
    prompt?: unknown;
  }) => {
    prompts.push(JSON.stringify(options.prompt));
    const step = steps[Math.min(call++, steps.length - 1)];
    if (step === "hang") {
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener("abort", () =>
          reject(options.abortSignal?.reason ?? new Error("aborted")),
        );
      });
    }
    if (typeof step === "function") step();
    if (typeof step === "object") return textResponse(step.text, step.finish);
    return textResponse(step as string);
  }) as unknown as DoGenerate;
  return {
    id,
    model: new MockLanguageModelV4({ doGenerate }),
    calls: () => call,
    prompts,
  };
}

const rateLimited = () => {
  throw new APICallError({
    message: "Too Many Requests",
    url: "https://example.test",
    requestBodyValues: {},
    statusCode: 429,
    isRetryable: true,
  });
};

const req = {
  step: "test",
  schema,
  system: "system",
  prompt: "prompt",
  temperature: 0.2,
  maxOutputTokens: 500,
};

const silent = () => {};

describe("generateStructured", () => {
  it("returns validated data from the first link", async () => {
    const primary = link("a", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary], req, { log: silent });
    expect(result.data).toEqual({ title: "Apple", year: 2011 });
    expect(result.link).toBe("a");
    expect(primary.calls()).toBe(1);
  });

  it("accepts fenced JSON via the lenient parser without a repair call", async () => {
    const primary = link(
      "a",
      'Here you go:\n```json\n{"title":"Apple","year":2011}\n```',
    );
    const result = await generateStructured([primary], req, { log: silent });
    expect(result.data.year).toBe(2011);
    expect(primary.calls()).toBe(1);
  });

  it("repairs once on schema failure using the same link", async () => {
    const primary = link(
      "a",
      '{"title":"A","year":"x"}',
      '{"title":"Apple","year":2011}',
    );
    const logs: AttemptLog[] = [];
    const result = await generateStructured([primary], req, {
      log: (l) => logs.push(l),
    });
    expect(result.data.title).toBe("Apple");
    expect(logs.map((l) => [l.kind, l.ok, l.errorCode])).toEqual([
      ["primary", false, "INVALID_OUTPUT"],
      ["repair", true, undefined],
    ]);
  });

  it("falls back to the next link when repair also fails", async () => {
    const primary = link("a", "not json", "still not json");
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(2);
  });

  it("moves to the next link immediately on 429 (no same-provider retry)", async () => {
    const primary = link("a", rateLimited);
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const logs: AttemptLog[] = [];
    const result = await generateStructured([primary, fallback], req, {
      log: (l) => logs.push(l),
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(1);
    expect(logs[0]).toMatchObject({
      link: "a",
      errorCode: "RATE_LIMITED",
      status: 429,
    });
  });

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

  it("repairs at most once per call, and the repair prompt carries the Zod issues", async () => {
    const primary = link("a", '{"title":"A","year":"x"}', "still bad");
    const fallback = link("b", "also bad");
    const error = await generateStructured([primary, fallback], req, {
      log: silent,
    }).catch((e: unknown) => e);
    expect((error as LlmUnavailableError).code).toBe("INVALID_OUTPUT");
    expect(primary.calls()).toBe(2); // primary + its single repair
    expect(fallback.calls()).toBe(1); // no second repair on the next link
    expect(primary.prompts[1]).toContain(
      "did not match the required JSON schema",
    );
    expect(primary.prompts[1]).toContain("year");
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

  it("does not repair truncated output (finishReason length) and falls back", async () => {
    const primary = link("a", { text: '{"title":"Ap', finish: "length" });
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const logs: AttemptLog[] = [];
    const result = await generateStructured([primary, fallback], req, {
      log: (l) => logs.push(l),
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(1);
    expect(logs[0]).toMatchObject({
      errorCode: "INVALID_OUTPUT",
      finishReason: "length",
    });
  });

  it("moves to the next link on content-filter (e.g. Gemini RECITATION), no repair", async () => {
    const primary = link("a", { text: '{"title":', finish: "content-filter" });
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
    });
    expect(result.link).toBe("b");
    expect(primary.calls()).toBe(1);
  });

  it("is not retryable only when every link filtered the content", async () => {
    const filtered = { text: "", finish: "content-filter" as const };
    const error = await generateStructured(
      [link("a", filtered), link("b", filtered)],
      req,
      { log: silent },
    ).catch((e: unknown) => e);
    expect((error as LlmUnavailableError).code).toBe("CONTENT_FILTERED");
    expect((error as LlmUnavailableError).retryable).toBe(false);
  });

  it("a hanging link cannot starve the fallback: time is reserved for the next link", async () => {
    // Without the reserve the primary would hang for its full 6 s attempt timeout,
    // leaving 1 s (< 3 s minimum) and no fallback. With it: 3.5 s, then the fallback.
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
    // A fractional remaining budget used to make every later attempt fail before the call.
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

  it("throws a retryable LlmUnavailableError when every link fails", async () => {
    const error = await generateStructured(
      [link("a", rateLimited), link("b", rateLimited)],
      req,
      {
        log: silent,
      },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect((error as LlmUnavailableError).retryable).toBe(true);
    expect((error as LlmUnavailableError).code).toBe("RATE_LIMITED");
    expect((error as LlmUnavailableError).attempts).toHaveLength(2);
  });

  it("does not start a new attempt when a slow link used up the total budget", async () => {
    // The primary hangs until its 3.2 s timeout; 0.8 s remain < 3 s minimum per attempt.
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

  it("fails with NO_PROVIDER on an empty chain", async () => {
    const error = await generateStructured([], req, { log: silent }).catch(
      (e: unknown) => e,
    );
    expect((error as LlmUnavailableError).code).toBe("NO_PROVIDER");
    expect((error as LlmUnavailableError).retryable).toBe(false);
  });
});
