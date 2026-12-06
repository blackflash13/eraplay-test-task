import { getDeadline } from "@vercel/functions";
import { type Budget, DEFAULT_BUDGET } from "@/core/llm/generate-structured";

/** Kept after the LLM for reconnect + result transaction + response. */
const WRITE_RESERVE_MS = 6_000;

/**
 * LLM budget derived from the real function deadline (Vercel `getDeadline`) instead of a
 * fixed number. Call it right before the LLM call (the service gets it as a factory), so time
 * spent first (cold start, Neon resume, claim, load) counts.
 * Off Vercel it falls back to `requestStart + maxDurationMs`.
 */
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
