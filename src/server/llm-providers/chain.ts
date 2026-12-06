import {
  createGoogleGenerativeAI,
  type GoogleLanguageModelOptions,
} from "@ai-sdk/google";
import { createGroq, type GroqLanguageModelChatOptions } from "@ai-sdk/groq";
import type { LlmLink } from "@/core/llm/generate-structured";
import type { Env } from "@/env";

export type LlmPurpose = "facts" | "story";

const GROQ_ATTEMPT_TIMEOUT_MS = 10_000;

/**
 * Builds the ordered provider chain for a purpose from LLM_CHAIN_FACTS / LLM_CHAIN_STORY
 * ("google:model,groq:model"). Links without an API key are skipped, so a missing key
 * degrades instead of crashing.
 */
export function buildLlmChain(env: Env, purpose: LlmPurpose): LlmLink[] {
  const spec = purpose === "facts" ? env.LLM_CHAIN_FACTS : env.LLM_CHAIN_STORY;
  const links: LlmLink[] = [];
  for (const entry of spec.split(",")) {
    const [provider, ...rest] = entry.trim().split(":");
    const modelId = rest.join(":");
    if (!provider || !modelId) {
      console.warn(JSON.stringify({ evt: "llm_chain_bad_entry", purpose }));
      continue;
    }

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
        // Groq answers in ~1–2 s (measured); a hang should fail over in seconds, not 37 s.
        attemptTimeoutMs: GROQ_ATTEMPT_TIMEOUT_MS,
        providerOptions: {
          groq: {
            structuredOutputs: true,
            strictJsonSchema: true,
            reasoningEffort: "low",
          } satisfies GroqLanguageModelChatOptions,
        },
      });
    } else if (provider !== "google" && provider !== "groq") {
      console.warn(
        JSON.stringify({
          evt: "llm_chain_unknown_provider",
          provider,
          purpose,
        }),
      );
    }
  }
  return links;
}

/** Link ids only – safe for /api/health and logs. */
export function describeLlmChain(env: Env): {
  facts: string[];
  story: string[];
  missingKeys: string[];
} {
  const facts = buildLlmChain(env, "facts").map((l) => l.id);
  const story = buildLlmChain(env, "story").map((l) => l.id);
  const missingKeys: string[] = [];
  if (!env.GOOGLE_GENERATIVE_AI_API_KEY)
    missingKeys.push("GOOGLE_GENERATIVE_AI_API_KEY");
  if (!env.GROQ_API_KEY) missingKeys.push("GROQ_API_KEY");
  return { facts, story, missingKeys };
}
