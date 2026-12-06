import { connection } from "next/server";
import { getEnv } from "@/env";
import { checkDb } from "@/server/health";
import { describeLlmChain } from "@/server/llm-providers/chain";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "no-store" };

  let env: ReturnType<typeof getEnv>;
  try {
    env = getEnv();
  } catch (error) {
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
