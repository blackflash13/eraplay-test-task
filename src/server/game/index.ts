import { waitUntil } from "@vercel/functions";
import { TURNING_POINTS_PROMPT_VERSION } from "@/core/prompts/turning-points";
import { getEnv } from "@/env";
import { getDb, pingDb } from "@/server/db/client";
import { buildLlmChain } from "@/server/llm-providers/chain";
import { createLeaderCache } from "@/server/repositories/leader-cache";
import { createRateLimiter } from "@/server/repositories/rate-limits";
import { createSessionRepository } from "@/server/repositories/sessions";
import { createDailyLlmBudget } from "./daily-budget";
import { createGameService, type GameService } from "./service";

let service: GameService | undefined;

export function getGameService(): GameService {
  if (!service) {
    const env = getEnv();
    const limiter = createRateLimiter(getDb());
    service = createGameService({
      repo: createSessionRepository(getDb()),
      factsChain: buildLlmChain(env, "facts"),
      storyChain: buildLlmChain(env, "story"),
      warmDb: pingDb,
      leaderCache: createLeaderCache(getDb(), TURNING_POINTS_PROMPT_VERSION),
      spendLlmCall: createDailyLlmBudget(
        limiter,
        {
          global: env.LLM_DAILY_LIMIT,
          perClient: env.LLM_DAILY_LIMIT_PER_CLIENT,
        },
        { defer: waitUntil },
      ),
      limitCreate: createDailyLlmBudget(
        limiter,
        { global: 2_000, perClient: 50 },
        { globalKey: "sessions:global", defer: waitUntil },
      ),
    });
  }
  return service;
}
