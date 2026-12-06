import { connection } from "next/server";
import { getEnv } from "@/env";
import { checkDb } from "@/server/health";
import { describeLlmChain } from "@/server/llm-providers/chain";

export async function GET() {
  // Opt out of prerendering (Cache Components): health must be evaluated per request.
  await connection();
  const headers = { "Cache-Control": "no-store" };

  let env: ReturnType<typeof getEnv>;
  try {
    env = getEnv();
  } catch (error) {
    // parseEnv's message holds variable names and issues only, never values.
    // Log it for the operator; never return it publicly.
    console.error(
      JSON.stringify({ evt: "env_invalid", message: (error as Error).message }),
    );
    return Response.json(
      {
        error: {
          code: "MISCONFIGURED",
          message: "Server configuration is invalid.",
          retryable: false,
        },
      },
      { status: 500, headers },
    );
  }

  const db = await checkDb(Boolean(env.DATABASE_URL));
  // Report configured providers only; never call an LLM here (quota).
  const llm = describeLlmChain(env);
  const healthy =
    db.status === "ok" && llm.facts.length > 0 && llm.story.length > 0;

  return Response.json(
    {
      status: healthy ? "ok" : "degraded",
      db,
      llm,
      time: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503, headers },
  );
}
