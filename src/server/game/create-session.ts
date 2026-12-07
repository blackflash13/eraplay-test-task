import { randomUUID } from "node:crypto";
import { generateStructured } from "@/core/llm/generate-structured";
import {
  normalizeLeaderName,
  TURNING_POINTS_SYSTEM,
  turningPointsPrompt,
} from "@/core/prompts/turning-points";
import {
  selectTurningPoints,
  type TurningPointsResult,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import { type PublicSession, toPublicSession } from "@/core/session/game";
import { withDbRetry } from "@/server/db/retry";
import { refusal } from "./errors";
import type { GameDeps, LlmCallOptions } from "./types";

export type CreateInput = {
  ownerId: string;
  leaderInput: string;
  requestId?: string;
  llm: LlmCallOptions;
};

export function createSessionCreator({
  repo,
  factsChain,
  warmDb,
  leaderCache,
  spendLlmCall,
  limitCreate,
}: GameDeps) {
  async function researchLeader(input: CreateInput) {
    const warm = leaderCache ? undefined : warmDb?.().catch(() => undefined);
    await spendLlmCall?.(input.llm.clientKey);
    const result = await generateStructured(
      factsChain,
      {
        step: "turning_points",
        schema: turningPointsResultSchema,
        system: TURNING_POINTS_SYSTEM,
        prompt: turningPointsPrompt(input.leaderInput),
        temperature: 0,
        maxOutputTokens: 2_500,
        abortSignal: input.llm.abortSignal,
      },
      { budget: input.llm.budget() },
    );
    await warm;
    return result;
  }

  function isCacheableLink(link: string) {
    return link === factsChain[0]?.id && link.startsWith("google:");
  }

  async function lookupCache(cacheKey: string) {
    if (!leaderCache) return null;
    return withDbRetry("leader_cache_get", () =>
      leaderCache.get(cacheKey),
    ).catch(() => null);
  }

  async function cacheQuietly(
    cacheKey: string,
    payload: TurningPointsResult,
    model: string,
  ) {
    try {
      await leaderCache?.put(cacheKey, payload, model);
    } catch (error) {
      console.error(
        JSON.stringify({
          evt: "leader_cache_put_failed",
          name: (error as Error).name,
        }),
      );
    }
  }

  return async function create(input: CreateInput): Promise<PublicSession> {
    const { requestId } = input;
    const cacheKey = normalizeLeaderName(input.leaderInput);
    const [existing, cached] = await Promise.all([
      requestId
        ? withDbRetry("session_replay", () =>
            repo.getWithRounds(requestId, input.ownerId),
          )
        : null,
      lookupCache(cacheKey),
    ]);
    if (existing) return toPublicSession(existing.session, existing.rounds);
    await limitCreate?.(input.llm.clientKey);
    const facts = cached
      ? { data: cached, link: "cache" }
      : await researchLeader(input);
    const selection = selectTurningPoints(facts.data);
    if (selection.kind === "refused") throw refusal(selection);
    const cacheWrite =
      !cached && isCacheableLink(facts.link)
        ? cacheQuietly(cacheKey, facts.data, facts.link)
        : undefined;
    const [session] = await Promise.all([
      withDbRetry("session_create", () =>
        repo.create({
          id: requestId ?? randomUUID(),
          ownerId: input.ownerId,
          leaderInput: input.leaderInput,
          leaderName: selection.leaderName,
          turningPoints: selection.points,
        }),
      ),
      cacheWrite,
    ]);
    return toPublicSession(session, []);
  };
}
