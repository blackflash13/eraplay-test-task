import {
  APICallError,
  generateText,
  type LanguageModel,
  NoObjectGeneratedError,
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
};

export type StructuredRequest<T> = {
  /** Logical step name for logs, e.g. "turning_points". */
  step: string;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
};

export type Budget = {
  /** Per-attempt timeout. */
  attemptTimeoutMs: number;
  /** Total wall-clock budget across all links and the repair call. */
  totalMs: number;
};

export const DEFAULT_BUDGET: Budget = {
  attemptTimeoutMs: 40_000,
  totalMs: 55_000,
};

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
  readonly retryable = true;
  constructor(
    readonly code: LlmErrorCode,
    readonly attempts: AttemptLog[],
  ) {
    super(`All LLM providers failed (last: ${code})`);
    this.name = "LlmUnavailableError";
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
    };

function classify(error: unknown): { code: LlmErrorCode; status?: number } {
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 429) return { code: "RATE_LIMITED", status: 429 };
    return { code: "PROVIDER_ERROR", status: error.statusCode };
  }
  if (
    error instanceof Error &&
    /abort|timeout/i.test(`${error.name} ${error.message}`)
  ) {
    return { code: "TIMEOUT" };
  }
  return { code: "PROVIDER_ERROR" };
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
  ): Promise<AttemptOutcome<T>> => {
    const remaining = deadline - performance.now();
    const timeout = Math.min(budget.attemptTimeoutMs, remaining);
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
      });
      entry.finishReason = result.finishReason;
      entry.inTokens = result.usage.inputTokens;
      entry.outTokens = result.usage.outputTokens;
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
        };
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

  for (const link of chain) {
    if (deadline - performance.now() < MIN_ATTEMPT_MS) {
      lastCode = "BUDGET_EXHAUSTED";
      break;
    }
    const first = await attempt(link, "primary", req.prompt);
    if (first.ok) return done(first.data, link);
    lastCode = first.code;

    if (
      first.code === "INVALID_OUTPUT" &&
      !repairUsed &&
      deadline - performance.now() >= MIN_ATTEMPT_MS
    ) {
      repairUsed = true;
      const repaired = await attempt(
        link,
        "repair",
        repairPrompt(req.prompt, first.rawText, first.validationError),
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
