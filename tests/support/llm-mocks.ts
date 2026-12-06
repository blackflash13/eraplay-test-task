import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import {
  type AttemptLog,
  generateStructured,
  type LlmLink,
  LlmUnavailableError,
} from "@/core/llm/generate-structured";

export const schema = z.object({
  title: z.string().min(3),
  year: z.number().int(),
});

export const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

export type Finish = "stop" | "length" | "content-filter";

export const textResponse = (text: string, finish: Finish = "stop") => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: finish, raw: undefined },
  usage,
  warnings: [],
});

export type DoGenerate = ConstructorParameters<
  typeof MockLanguageModelV4
>[0] extends infer O
  ? O extends { doGenerate?: infer D }
    ? D
    : never
  : never;

export function link(
  id: string,
  ...steps: Array<
    string | (() => never) | "hang" | { text: string; finish: Finish }
  >
): LlmLink & { calls: () => number; prompts: string[] } {
  let call = 0;
  const prompts: string[] = [];
  const doGenerate = (async (options: {
    abortSignal?: AbortSignal;
    prompt?: unknown;
  }) => {
    prompts.push(JSON.stringify(options.prompt));
    const step = steps[Math.min(call++, steps.length - 1)];
    if (step === "hang") {
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener("abort", () =>
          reject(options.abortSignal?.reason ?? new Error("aborted")),
        );
      });
    }
    if (typeof step === "function") step();
    if (typeof step === "object") return textResponse(step.text, step.finish);
    return textResponse(step as string);
  }) as unknown as DoGenerate;
  return {
    id,
    model: new MockLanguageModelV4({ doGenerate }),
    calls: () => call,
    prompts,
  };
}

export const rateLimited = () => {
  throw new APICallError({
    message: "Too Many Requests",
    url: "https://example.test",
    requestBodyValues: {},
    statusCode: 429,
    isRetryable: true,
  });
};

export const req = {
  step: "test",
  schema,
  system: "system",
  prompt: "prompt",
  temperature: 0.2,
  maxOutputTokens: 500,
};

export const silent = () => {};

export type { AttemptLog, LlmLink };
export { APICallError, generateStructured, LlmUnavailableError, z };
