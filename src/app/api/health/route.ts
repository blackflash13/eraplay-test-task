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
  } catch {
    // Variable names are logged by parseEnv's error; never return them publicly.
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
