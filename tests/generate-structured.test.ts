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

const textResponse = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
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
  ...steps: Array<string | (() => never) | "hang">
): LlmLink & { calls: () => number } {
  let call = 0;
  const doGenerate = (async (options: { abortSignal?: AbortSignal }) => {
    const step = steps[Math.min(call++, steps.length - 1)];
    if (step === "hang") {
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener("abort", () =>
          reject(options.abortSignal?.reason ?? new Error("aborted")),
        );
      });
    }
    if (typeof step === "function") step();
    return textResponse(step as string);
  }) as unknown as DoGenerate;
  return {
    id,
    model: new MockLanguageModelV4({ doGenerate }),
    calls: () => call,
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
    const result = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: { attemptTimeoutMs: 50, totalMs: 10_000 },
    });
    expect(result.link).toBe("b");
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

  it("does not start a new attempt when the total budget is exhausted", async () => {
    const primary = link("a", "hang");
    const fallback = link("b", '{"title":"Apple","year":2011}');
    const error = await generateStructured([primary, fallback], req, {
      log: silent,
      budget: { attemptTimeoutMs: 100, totalMs: 100 },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(fallback.calls()).toBe(0);
  });

  it("fails with NO_PROVIDER on an empty chain", async () => {
    const error = await generateStructured([], req, { log: silent }).catch(
      (e: unknown) => e,
    );
    expect((error as LlmUnavailableError).code).toBe("NO_PROVIDER");
  });
});
