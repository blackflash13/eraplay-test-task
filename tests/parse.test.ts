import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  extractFirstJsonObject,
  parseJsonLoose,
  parseStructured,
} from "@/core/llm/parse";

const schema = z.object({ name: z.string(), year: z.number().int() });

describe("parseJsonLoose", () => {
  it("parses plain JSON", () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it("strips a ```json fence", () => {
    expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({
      ok: true,
      value: { a: 1 },
    });
  });

  it("extracts JSON surrounded by prose", () => {
    expect(
      parseJsonLoose('Sure! Here it is: {"a":{"b":"}"}} Hope it helps.'),
    ).toEqual({
      ok: true,
      value: { a: { b: "}" } },
    });
  });

  it("fails on truncated JSON", () => {
    const result = parseJsonLoose('{"a": {"b": "unfinished');
    expect(result.ok).toBe(false);
  });
});

describe("extractFirstJsonObject", () => {
  it("ignores braces inside strings and escaped quotes", () => {
    expect(extractFirstJsonObject('x {"s":"a \\" } b"} y')).toBe(
      '{"s":"a \\" } b"}',
    );
  });
});

describe("parseStructured", () => {
  it("returns typed data for valid JSON", () => {
    expect(parseStructured('{"name":"Apple","year":2011}', schema)).toEqual({
      ok: true,
      value: { name: "Apple", year: 2011 },
    });
  });

  it("returns a readable error list for wrong types", () => {
    const result = parseStructured('{"name":"Apple","year":"2011"}', schema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/year/);
  });
});
