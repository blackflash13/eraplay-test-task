import { getDeadline } from "@vercel/functions";
import { type Budget, DEFAULT_BUDGET } from "@/core/llm/generate-structured";

const WRITE_RESERVE_MS = 6_000;

export function requestBudget(
  requestStart: number,
  maxDurationMs = 60_000,
  now = Date.now(),
): Budget {
  const hardDeadline = getDeadline()?.getTime() ?? requestStart + maxDurationMs;
  const totalMs = Math.max(
    0,
    Math.min(DEFAULT_BUDGET.totalMs, hardDeadline - now - WRITE_RESERVE_MS),
  );
  return { ...DEFAULT_BUDGET, totalMs };
}
