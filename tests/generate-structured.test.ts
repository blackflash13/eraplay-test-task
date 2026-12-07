import { describe, expect, it } from "vitest";
import {
  type AttemptLog,
  generateStructured,
  LlmUnavailableError,
  link,
  rateLimited,
  req,
  silent,
} from "./support/llm-mocks";

describe("generateStructured: output, repair, fallback", () => {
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

  it("repairs at most once per call, and the repair prompt carries the Zod issues", async () => {
    const primary = link("a", '{"title":"A","year":"x"}', "still bad");
    const fallback = link("b", "also bad");
    const error = await generateStructured([primary, fallback], req, {
      log: silent,
    }).catch((e: unknown) => e);
    expect((error as LlmUnavailableError).code).toBe("INVALID_OUTPUT");
    expect(primary.calls()).toBe(2);
    expect(fallback.calls()).toBe(1);
    expect(primary.prompts[1]).toContain(
      "did not match the required JSON schema",
    );
    expect(primary.prompts[1]).toContain("year");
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

  it("stays retryable when an earlier link failed transiently and the last one filtered", async () => {
    const error = await generateStructured(
      [
        link("a", rateLimited),
        link("b", { text: "", finish: "content-filter" }),
      ],
      req,
      { log: silent },
    ).catch((e: unknown) => e);
    expect((error as LlmUnavailableError).code).toBe("RATE_LIMITED");
    expect((error as LlmUnavailableError).retryable).toBe(true);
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

  it("fails with NO_PROVIDER on an empty chain", async () => {
    const error = await generateStructured([], req, { log: silent }).catch(
      (e: unknown) => e,
    );
    expect((error as LlmUnavailableError).code).toBe("NO_PROVIDER");
    expect((error as LlmUnavailableError).retryable).toBe(false);
  });
});
