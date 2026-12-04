import { z } from "zod";

/**
 * Server-side environment, validated with Zod. Parsed lazily (on first use) so
 * `next build` does not require runtime secrets; invalid values fail fast at runtime.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url().optional(),
  DATABASE_URL_UNPOOLED: z.url().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  // Ordered provider chains, "provider:model" pairs (NOTES.md, iteration 2 measurements).
  // Facts (turning points): accuracy first – Gemini 3.6 Flash was the only model with correct years.
  LLM_CHAIN_FACTS: z
    .string()
    .min(1)
    .default(
      "google:gemini-3.6-flash,google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b",
    ),
  // Story (scenario/consequence): latency first – Groq answers in ~1–2 s vs ~30 s.
  LLM_CHAIN_STORY: z
    .string()
    .min(1)
    .default(
      "groq:openai/gpt-oss-120b,google:gemini-3.5-flash-lite,google:gemini-3.6-flash",
    ),
  GEMINI_THINKING_LEVEL: z
    .enum(["minimal", "low", "medium", "high"])
    .default("minimal"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // Treat empty strings (e.g. "KEY=" in .env files) as unset.
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ""),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    // Report variable names and issues only, never values.
    const fields = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment variables – ${fields}`);
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
