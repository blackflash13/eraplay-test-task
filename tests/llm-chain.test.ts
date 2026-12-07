import { describe, expect, it } from "vitest";
import type { Env } from "@/env";
import { buildLlmChain } from "@/server/llm-providers/chain";

const env = {
  GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
  GROQ_API_KEY: "test-key",
  GEMINI_THINKING_LEVEL: "minimal",
  LLM_CHAIN_FACTS:
    "google:gemini-3.6-flash,google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b",
  LLM_CHAIN_STORY:
    "groq:openai/gpt-oss-120b,google:gemini-3.5-flash-lite,google:gemini-3.6-flash",
} as unknown as Env;

describe("buildLlmChain attempt timeouts", () => {
  it("the first facts link gets 18 s, other links with a fallback fail over after 10 s, the last Gemini link keeps the full budget", () => {
    const facts = buildLlmChain(env, "facts").map((l) => l.attemptTimeoutMs);
    expect(facts).toEqual([18_000, 10_000, 10_000]);
    const story = buildLlmChain(env, "story").map((l) => l.attemptTimeoutMs);
    expect(story).toEqual([10_000, 10_000, undefined]);
  });
});
