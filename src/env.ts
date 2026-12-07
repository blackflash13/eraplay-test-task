import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url().optional(),
  DATABASE_URL_UNPOOLED: z.url().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  LLM_CHAIN_FACTS: z
    .string()
    .min(1)
    .default(
      "google:gemini-3.6-flash,google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b",
    ),
  LLM_CHAIN_STORY: z
    .string()
    .min(1)
    .default(
      "groq:openai/gpt-oss-120b,google:gemini-3.5-flash-lite,google:gemini-3.6-flash",
    ),
  LLM_DAILY_LIMIT: z.coerce.number().int().min(1).default(400),
  LLM_DAILY_LIMIT_PER_CLIENT: z.coerce.number().int().min(1).default(100),
  IP_HASH_SECRET: z.string().min(16).optional(),
  GEMINI_THINKING_LEVEL: z
    .enum(["minimal", "low", "medium", "high"])
    .default("minimal"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ""),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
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
