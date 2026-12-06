import { describe, expect, it } from "vitest";
import { normalizeLeaderName } from "@/core/prompts/turning-points";
import {
  selectTurningPoints,
  type TurningPoint,
  type TurningPointsResult,
  toPublicTurningPoint,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";

const point = (overrides: Partial<TurningPoint>): TurningPoint => ({
  id: "p",
  year: 2011,
  title: "Taking over Apple",
  context: "Steve Jobs steps down as CEO.",
  stakes: "The future of Apple.",
  whatActuallyHappened: "Cook became CEO and focused on operations.",
  confidence: "high",
  ...overrides,
});

const ok = (points: TurningPoint[]): TurningPointsResult => ({
  status: "ok",
  canonicalName: "Tim Cook",
  candidates: null,
  points,
});

describe("selectTurningPoints", () => {
  it("keeps only high-confidence points when there are at least two, sorted by year", () => {
    const result = selectTurningPoints(
      ok([
        point({ id: "b", year: 2014, confidence: "high" }),
        point({ id: "a", year: 2011, confidence: "high" }),
        point({ id: "c", year: 2016, confidence: "medium" }),
      ]),
    );
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.points.map((p) => p.year)).toEqual([2011, 2014]);
      // ids are assigned by the server, not trusted from the model
      expect(result.points.map((p) => p.id)).toEqual(["tp1", "tp2"]);
    }
  });

  it("falls back to medium when fewer than two are high (no false refusal)", () => {
    const result = selectTurningPoints(
      ok([
        point({ id: "a", confidence: "high" }),
        point({ id: "b", confidence: "medium" }),
      ]),
    );
    expect(result.kind).toBe("ok");
  });

  it("refuses when fewer than two usable points remain", () => {
    const result = selectTurningPoints(
      ok([
        point({ id: "a", confidence: "high" }),
        point({ id: "b", confidence: "low" }),
      ]),
    );
    expect(result).toEqual({
      kind: "refused",
      reason: "insufficient",
      candidates: [],
    });
  });

  it("refuses on a non-ok status and passes candidates through", () => {
    const result = selectTurningPoints({
      status: "ambiguous",
      canonicalName: null,
      candidates: ["Steve Jobs", "Steve Ballmer"],
      points: [],
    });
    expect(result).toEqual({
      kind: "refused",
      reason: "ambiguous",
      candidates: ["Steve Jobs", "Steve Ballmer"],
    });
  });
});

describe("turningPointsResultSchema", () => {
  it("rejects an invented far-future year", () => {
    const parsed = turningPointsResultSchema.safeParse(
      ok([point({ year: 2300 })]),
    );
    expect(parsed.success).toBe(false);
  });

  it("requires nullable fields to be present (Groq strict mode)", () => {
    const parsed = turningPointsResultSchema.safeParse({
      status: "unknown",
      points: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("toPublicTurningPoint", () => {
  it("hides the spoiler and the confidence", () => {
    const pub = toPublicTurningPoint(point({}));
    expect(pub).not.toHaveProperty("whatActuallyHappened");
    expect(pub).not.toHaveProperty("confidence");
  });
});

describe("normalizeLeaderName", () => {
  it("normalizes case, spaces and diacritics for the cache key", () => {
    expect(normalizeLeaderName("  Zhang   Yìmíng ")).toBe("zhang yiming");
    expect(normalizeLeaderName("TIM COOK")).toBe("tim cook");
  });
});

describe("turning points schema limits", () => {
  it("rejects a year in the future (hallucination), accepts the current year", () => {
    const thisYear = new Date().getUTCFullYear();
    const parse = (year: number) =>
      turningPointsResultSchema.safeParse(ok([point({ year })])).success;
    expect(parse(thisYear)).toBe(true);
    expect(parse(thisYear + 1)).toBe(false);
  });

  it("accepts up to 5 points without a repair; keeps the model's first 3, sorted by year", () => {
    const five = [2016, 1998, 2011, 2005, 2020].map((year) =>
      point({ year, confidence: "high" }),
    );
    expect(turningPointsResultSchema.safeParse(ok(five)).success).toBe(true);
    const result = selectTurningPoints(ok(five));
    expect(result.kind === "ok" && result.points.map((p) => p.year)).toEqual([
      1998, 2011, 2016,
    ]);
  });
});
