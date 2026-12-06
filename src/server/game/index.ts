import { getEnv } from "@/env";
import { getDb, pingDb } from "@/server/db/client";
import { buildLlmChain } from "@/server/llm-providers/chain";
import { createSessionRepository } from "@/server/repositories/sessions";
import { createGameService, type GameService } from "./service";

let service: GameService | undefined;

/** Composition root for route handlers (one per instance). */
export function getGameService(): GameService {
  if (!service) {
    const env = getEnv();
    service = createGameService({
      repo: createSessionRepository(getDb()),
      factsChain: buildLlmChain(env, "facts"),
      storyChain: buildLlmChain(env, "story"),
      warmDb: pingDb,
    });
  }
  return service;
}
