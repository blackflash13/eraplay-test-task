import {
  createGoogleGenerativeAI,
  type GoogleLanguageModelOptions,
} from "@ai-sdk/google";
import { createGroq, type GroqLanguageModelChatOptions } from "@ai-sdk/groq";
import type { LlmLink } from "@/core/llm/generate-structured";
import type { Env } from "@/env";

/**
 * Builds the ordered provider chain from LLM_CHAIN ("google:model,groq:model").
 * Links without an API key are skipped, so a missing key degrades instead of crashing.
 */
export function buildLlmChain(env: Env): LlmLink[] {
  const links: LlmLink[] = [];
  for (const entry of env.LLM_CHAIN.split(",")) {
    const [provider, ...rest] = entry.trim().split(":");
    const modelId = rest.join(":");
    if (!provider || !modelId) continue;

    if (provider === "google" && env.GOOGLE_GENERATIVE_AI_API_KEY) {
      const google = createGoogleGenerativeAI({
        apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
      });
      links.push({
        id: `google:${modelId}`,
        model: google(modelId),
        providerOptions: {
          google: {
            thinkingConfig: { thinkingLevel: env.GEMINI_THINKING_LEVEL },
            structuredOutputs: true,
          } satisfies GoogleLanguageModelOptions,
        },
      });
    } else if (provider === "groq" && env.GROQ_API_KEY) {
      const groq = createGroq({ apiKey: env.GROQ_API_KEY });
      links.push({
        id: `groq:${modelId}`,
        model: groq(modelId),
        providerOptions: {
          groq: {
            structuredOutputs: true,
            strictJsonSchema: true,
            reasoningEffort: "low",
          } satisfies GroqLanguageModelChatOptions,
        },
      });
    }
  }
  return links;
}

/** Link ids only – safe for /api/health and logs. */
export function describeLlmChain(env: Env): {
  configured: string[];
  missingKeys: string[];
} {
  const configured = buildLlmChain(env).map((l) => l.id);
  const missingKeys: string[] = [];
  if (!env.GOOGLE_GENERATIVE_AI_API_KEY)
    missingKeys.push("GOOGLE_GENERATIVE_AI_API_KEY");
  if (!env.GROQ_API_KEY) missingKeys.push("GROQ_API_KEY");
  return { configured, missingKeys };
}
