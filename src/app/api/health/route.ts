import { connection } from "next/server";
import { getEnv } from "@/env";
import { pingDb } from "@/server/db/client";
import { describeLlmChain } from "@/server/llm-providers/chain";

export async function GET() {
  // Opt out of prerendering (Cache Components): health must be evaluated per request.
  await connection();
  const env = getEnv();

  let db: { status: "ok"; ms: number } | { status: "error" | "not_configured" };
  if (!env.DATABASE_URL) {
    db = { status: "not_configured" };
  } else {
    try {
      db = { status: "ok", ms: await pingDb() };
    } catch (error) {
      console.error(
        JSON.stringify({
          evt: "health_db_error",
          message: (error as Error).message,
        }),
      );
      db = { status: "error" };
    }
  }

  // Report configured providers only; never call an LLM here (quota).
  const llm = describeLlmChain(env);
  const healthy = db.status === "ok" && llm.configured.length > 0;

  return Response.json(
    {
      status: healthy ? "ok" : "degraded",
      db,
      llm,
      time: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
