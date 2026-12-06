import { z } from "zod";

/**
 * LLM schemas: every field is required (nullable instead of optional) so the same
 * JSON Schema works with Groq strict mode. Text limits are ~2× the prompt targets:
 * Zod guards structure, not word counts (PLAN.md §14.6).
 */
export const turningPointSchema = z.object({
  id: z.string().min(1).max(40),
  // A turning point is in the past: anything after the current year is a hallucination.
  year: z.number().int().min(1850).max(new Date().getUTCFullYear()),
  title: z.string().min(3).max(120),
  context: z.string().min(10).max(700),
  stakes: z.string().min(5).max(350),
  whatActuallyHappened: z.string().min(10).max(700),
  confidence: z.enum(["high", "medium", "low"]),
});

export const turningPointsResultSchema = z.object({
  status: z.enum(["ok", "unknown", "not_business_leader", "ambiguous"]),
  canonicalName: z.string().max(120).nullable(),
  candidates: z.array(z.string().max(120)).max(5).nullable(),
  // Tolerant: the prompt asks for exactly 3, but a 4th or 5th point must not cost a repair
  // call (4–28 s on Gemini); selectTurningPoints keeps the best 3.
  points: z.array(turningPointSchema).max(5),
});

export type TurningPoint = z.infer<typeof turningPointSchema>;
export type TurningPointsResult = z.infer<typeof turningPointsResultSchema>;

export type TurningPointsSelection =
  | { kind: "ok"; leaderName: string; points: TurningPoint[] }
  | {
      kind: "refused";
      reason: "unknown" | "not_business_leader" | "ambiguous" | "insufficient";
      candidates: string[];
    };

/**
 * Prefer high-confidence moments; fall back to medium when fewer than 2 are high.
 * Refuse only on a non-ok status, or when fewer than 2 usable moments remain.
 */
export function selectTurningPoints(
  result: TurningPointsResult,
): TurningPointsSelection {
  const candidates = result.candidates ?? [];
  if (result.status !== "ok") {
    return { kind: "refused", reason: result.status, candidates };
  }
  const high = result.points.filter((p) => p.confidence === "high");
  const usable =
    high.length >= 2
      ? high
      : result.points.filter(
          (p) => p.confidence === "high" || p.confidence === "medium",
        );
  if (usable.length < 2 || !result.canonicalName) {
    return { kind: "refused", reason: "insufficient", candidates };
  }
  // Take the model's first 3 (its own ranking), then order chronologically: sorting first
  // would drop the most recent – often the best-known – events.
  // Server-assigned ids: the model's ids may repeat, and `choose` looks points up by id.
  const points = usable
    .slice(0, 3)
    .sort((a, b) => a.year - b.year)
    .map((p, i) => ({ ...p, id: `tp${i + 1}` }));
  return { kind: "ok", leaderName: result.canonicalName, points };
}

/** Public view: never leak the "what actually happened" spoiler before the ending. */
export function toPublicTurningPoint(point: TurningPoint) {
  const {
    whatActuallyHappened: _spoiler,
    confidence: _confidence,
    ...rest
  } = point;
  return rest;
}
