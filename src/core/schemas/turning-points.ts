import { z } from "zod";

export const turningPointSchema = z.object({
  id: z.string().min(1).max(40),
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
  const points = usable
    .slice(0, 3)
    .sort((a, b) => a.year - b.year)
    .map((p, i) => ({ ...p, id: `tp${i + 1}` }));
  return { kind: "ok", leaderName: result.canonicalName, points };
}

export function toPublicTurningPoint(point: TurningPoint) {
  const {
    whatActuallyHappened: _spoiler,
    confidence: _confidence,
    ...rest
  } = point;
  return rest;
}
