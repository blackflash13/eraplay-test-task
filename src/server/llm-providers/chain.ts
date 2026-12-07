import {
  createGoogleGenerativeAI,
  type GoogleLanguageModelOptions,
} from "@ai-sdk/google";
import { createGroq, type GroqLanguageModelChatOptions } from "@ai-sdk/groq";
import type { LlmLink } from "@/core/llm/generate-structured";
import type { Env } from "@/env";

export type LlmPurpose = "facts" | "story";

const FAILOVER_ATTEMPT_TIMEOUT_MS = 10_000;
const FIRST_FACTS_ATTEMPT_TIMEOUT_MS = 18_000;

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
  return links.map((link, index) => {
    if (purpose === "facts" && index === 0 && links.length > 1) {
      return { ...link, attemptTimeoutMs: FIRST_FACTS_ATTEMPT_TIMEOUT_MS };
    }
    return index < links.length - 1 || link.id.startsWith("groq:")
      ? { ...link, attemptTimeoutMs: FAILOVER_ATTEMPT_TIMEOUT_MS }
      : link;
  });
}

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
