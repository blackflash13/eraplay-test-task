import {
  APICallError,
  generateText,
  type LanguageModel,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
} from "ai";
import type { z } from "zod";
import { parseStructured } from "./parse";

type ProviderOptions = NonNullable<
  Parameters<typeof generateText>[0]["providerOptions"]
>;

/** One link of the provider chain (Chain of Responsibility). */
export type LlmLink = {
  /** "provider:model", used for logs and cache metadata. */
  id: string;
  model: LanguageModel;
  providerOptions?: ProviderOptions;
  /** Per-link cap (a fast provider that hangs should fail fast); defaults to the budget's. */
  attemptTimeoutMs?: number;
};

export type StructuredRequest<T> = {
  /** Logical step name for logs, e.g. "turning_points". */
  step: string;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  /** Aborts all attempts, e.g. the incoming request's signal when the client disconnects. */
  abortSignal?: AbortSignal;
};

export type Budget = {
  /** Per-attempt timeout. */
  attemptTimeoutMs: number;
  /**
   * Total wall-clock budget across all links and the repair call. Route handlers derive it
   * from the function deadline (see server/llm-providers/budget.ts), not a fixed number.
   */
  totalMs: number;
  /** Time kept for the next link before a repair is attempted on the current one. */
  nextLinkReserveMs?: number;
};

/** Standalone default (scripts); maxDuration 60 s minus DB claim/write and cold-start slack. */
export const DEFAULT_BUDGET: Budget = {
  attemptTimeoutMs: 40_000,
  totalMs: 45_000,
};

const DEFAULT_NEXT_LINK_RESERVE_MS = 8_000;

/** Below this remaining budget a new attempt is not worth starting. */
const MIN_ATTEMPT_MS = 3_000;

export type LlmErrorCode =
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "PROVIDER_ERROR"
  | "INVALID_OUTPUT"
  | "CONTENT_FILTERED"
  | "NO_PROVIDER"
  | "BUDGET_EXHAUSTED";

export class LlmUnavailableError extends Error {
  /** Misconfiguration, or content filtered by every link, does not get better on retry. */
  readonly retryable: boolean;
  constructor(
    readonly code: LlmErrorCode,
    readonly attempts: AttemptLog[],
  ) {
    super(`All LLM providers failed (last: ${code})`);
    this.name = "LlmUnavailableError";
    this.retryable = code !== "NO_PROVIDER" && code !== "CONTENT_FILTERED";
  }
}

export type AttemptLog = {
  evt: "llm_call";
  step: string;
  link: string;
  kind: "primary" | "repair";
  ms: number;
  ok: boolean;
  errorCode?: LlmErrorCode;
  status?: number;
  finishReason?: string;
  inTokens?: number;
  outTokens?: number;
  reasoningTokens?: number;
};

export type StructuredResult<T> = {
  data: T;
  link: string;
  latencyMs: number;
  attempts: AttemptLog[];
};

type Logger = (entry: AttemptLog) => void;

const defaultLogger: Logger = (entry) => console.info(JSON.stringify(entry));

type AttemptOutcome<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: LlmErrorCode;
      rawText?: string;
      validationError?: string;
      /** Truncated output: a repair with the same token cap would truncate again. */
      noRepair?: boolean;
      ms?: number;
    };

function isAbortLike(error: unknown): boolean {
  // Providers may wrap the abort/timeout as the `cause` of an APICallError.
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    if (e instanceof Error && /abort|timeout/i.test(`${e.name} ${e.message}`)) {
      return true;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

function classify(error: unknown): { code: LlmErrorCode; status?: number } {
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  if (status === 429) return { code: "RATE_LIMITED", status };
  if (isAbortLike(error)) return { code: "TIMEOUT", status };
  return { code: "PROVIDER_ERROR", status };
}

/**
 * Generates schema-valid JSON with a provider chain:
 * link → (Zod failure → 1 repair on the same link) → next link → LlmUnavailableError.
 * Timeouts, 429 and 5xx move straight to the next link (no same-provider retry).
 */
export async function generateStructured<T>(
  chain: LlmLink[],
  req: StructuredRequest<T>,
  options: { budget?: Budget; log?: Logger } = {},
): Promise<StructuredResult<T>> {
  const budget = options.budget ?? DEFAULT_BUDGET;
  const nextLinkReserveMs =
    budget.nextLinkReserveMs ?? DEFAULT_NEXT_LINK_RESERVE_MS;
  const log = options.log ?? defaultLogger;
  const started = performance.now();
  const deadline = started + budget.totalMs;
  const attempts: AttemptLog[] = [];
  let lastCode: LlmErrorCode =
    chain.length === 0 ? "NO_PROVIDER" : "BUDGET_EXHAUSTED";
  let repairUsed = false;

  const attempt = async (
    link: LlmLink,
    kind: AttemptLog["kind"],
    prompt: string,
    /** Time kept for later links: a hanging link must not starve the fallback. */
    reserveMs: number,
  ): Promise<AttemptOutcome<T>> => {
    const remaining = deadline - performance.now();
    // Whole milliseconds: the AI SDK rejects a fractional timeout before calling the model
    // (found in re-review: every fallback after a slow link failed as PROVIDER_ERROR).
    const timeout = Math.floor(
      Math.min(
        link.attemptTimeoutMs ?? budget.attemptTimeoutMs,
        Math.max(MIN_ATTEMPT_MS, remaining - reserveMs),
        remaining,
      ),
    );
    const t0 = performance.now();
    const entry: AttemptLog = {
      evt: "llm_call",
      step: req.step,
      link: link.id,
      kind,
      ms: 0,
      ok: false,
    };
    try {
      const result = await generateText({
        model: link.model,
        system: req.system,
        prompt,
        temperature: req.temperature,
        maxOutputTokens: req.maxOutputTokens,
        output: Output.object({ schema: req.schema }),
        providerOptions: link.providerOptions,
        maxRetries: 0, // retry budget is ours, not the SDK's
        timeout,
        abortSignal: req.abortSignal,
      });
      entry.finishReason = result.finishReason;
      entry.inTokens = result.usage.inputTokens;
      entry.outTokens = result.usage.outputTokens;
      entry.reasoningTokens = result.usage.outputTokenDetails?.reasoningTokens;
      if (result.finishReason === "content-filter") {
        entry.errorCode = "CONTENT_FILTERED";
        return { ok: false, code: "CONTENT_FILTERED" };
      }
      const data = result.output as T;
      entry.ok = true;
      return { ok: true, data };
    } catch (error) {
      if (NoObjectGeneratedError.isInstance(error)) {
        entry.inTokens = error.usage?.inputTokens;
        entry.outTokens = error.usage?.outputTokens;
        entry.finishReason = error.finishReason;
        // The SDK parses even filtered/truncated text and throws here (AI SDK 7.1).
        if (error.finishReason === "content-filter") {
          entry.errorCode = "CONTENT_FILTERED";
          return { ok: false, code: "CONTENT_FILTERED" };
        }
        // The SDK could not parse/validate – try our lenient parser before repairing.
        const parsed = parseStructured(error.text ?? "", req.schema);
        if (parsed.ok) {
          entry.ok = true;
          return { ok: true, data: parsed.value };
        }
        entry.errorCode = "INVALID_OUTPUT";
        return {
          ok: false,
          code: "INVALID_OUTPUT",
          rawText: error.text,
          validationError: parsed.error,
          noRepair: error.finishReason === "length",
          ms: performance.now() - t0,
        };
      }
      if (NoOutputGeneratedError.isInstance(error)) {
        // E.g. the token cap was spent on reasoning before any text was produced.
        entry.errorCode = "INVALID_OUTPUT";
        return { ok: false, code: "INVALID_OUTPUT", noRepair: true };
      }
      const { code, status } = classify(error);
      entry.errorCode = code;
      entry.status = status;
      return { ok: false, code };
    } finally {
      entry.ms = Math.round(performance.now() - t0);
      attempts.push(entry);
      log(entry);
    }
  };

  for (const [index, link] of chain.entries()) {
    if (req.abortSignal?.aborted) break;
    if (deadline - performance.now() < MIN_ATTEMPT_MS) {
      lastCode = "BUDGET_EXHAUSTED";
      break;
    }
    const hasNextLink = index < chain.length - 1;
    const reserveMs = hasNextLink ? nextLinkReserveMs : 0;
    const first = await attempt(link, "primary", req.prompt, reserveMs);
    if (first.ok) return done(first.data, link);
    lastCode = first.code;
    // "content-filter" also covers Gemini RECITATION, which another provider usually
    // does not hit: no repair, move on. Non-retryable only if the last link filtered too.
    if (first.code === "CONTENT_FILTERED") continue;

    // A repair costs about as much as the first attempt. Only spend it if it can finish
    // and still leave room for the next link; otherwise the fallback is the better bet.
    const remaining = deadline - performance.now();
    const repairAffordable =
      remaining >=
      Math.max(MIN_ATTEMPT_MS, (first.ms ?? 0) * 1.2) +
        (hasNextLink ? nextLinkReserveMs : 0);
    if (
      first.code === "INVALID_OUTPUT" &&
      !first.noRepair &&
      !repairUsed &&
      repairAffordable
    ) {
      repairUsed = true;
      const repaired = await attempt(
        link,
        "repair",
        repairPrompt(req.prompt, first.rawText, first.validationError),
        reserveMs,
      );
      if (repaired.ok) return done(repaired.data, link);
      lastCode = repaired.code;
    }
  }
  throw new LlmUnavailableError(lastCode, attempts);

  function done(data: T, link: LlmLink): StructuredResult<T> {
    return {
      data,
      link: link.id,
      latencyMs: Math.round(performance.now() - started),
      attempts,
    };
  }
}

export function repairPrompt(
  originalPrompt: string,
  rawText: string | undefined,
  validationError: string | undefined,
): string {
  const previous = (rawText ?? "").slice(0, 4_000);
  return [
    originalPrompt,
    "",
    "Your previous answer did not match the required JSON schema.",
    `Problems:\n${validationError ?? "unparseable output"}`,
    `Previous answer (may be truncated):\n${previous}`,
    "Return the corrected JSON object only, keeping every field within the length limits.",
  ].join("\n");
}
