import { MIN_DECISION_LENGTH } from "@/core/limits";
import { generateStructured } from "@/core/llm/generate-structured";
import {
  consequenceWithNextScenarioPrompt,
  finalConsequencePrompt,
  firstScenarioPrompt,
  STORY_SYSTEM,
  type StoryContext,
  sanitizeDecision,
} from "@/core/prompts/story";
import {
  consequenceWithNextScenarioSchema,
  finalConsequenceSchema,
  scenarioSchema,
} from "@/core/schemas/story";
import { isFinalRound, type PublicSession } from "@/core/session/game";
import { withDbRetry } from "@/server/db/retry";
import type { RoundRow, SessionRow } from "@/server/db/schema";
import { ApiError } from "@/server/http/api";
import type { Claims } from "./claims";
import { FINAL_ROUND_NUDGE, isRejection, notFound, rejected } from "./errors";
import type { GameDeps, LlmCallOptions } from "./types";

export type ChooseInput = {
  id: string;
  ownerId: string;
  turningPointId: string;
  requestId: string;
  llm: LlmCallOptions;
};

export type DecideInput = {
  id: string;
  ownerId: string;
  decision: string;
  requestId: string;
  expectedRound: number;
  llm: LlmCallOptions;
};

function storyContext(
  session: SessionRow,
  rounds: RoundRow[],
  round: number,
): StoryContext {
  const point =
    session.chosenIndex === null
      ? undefined
      : session.turningPoints[session.chosenIndex];
  const current = rounds.find((r) => r.idx === round);
  if (!point || !current) throw notFound();
  return {
    leaderName: session.leaderName,
    turningPoint: point,
    transcript: rounds
      .filter((r) => r.idx < round && r.decision && r.consequence)
      .map((r) => ({
        scenarioTitle: r.scenario.title,
        decision: r.decision ?? "",
        outcome: r.consequence?.outcome ?? "",
      })),
    currentScenario: current.scenario,
    round,
    maxRounds: session.maxRounds,
  };
}

export function createStorySteps(
  { repo, storyChain, spendLlmCall }: GameDeps,
  claims: Claims,
) {
  async function choose(input: ChooseInput): Promise<PublicSession> {
    const { id, ownerId, requestId } = input;
    const claimed = await claims.claim(id, ownerId, requestId, "choose", 0);
    if (!claimed) return claims.resolveMiss(id, ownerId, requestId, "choose");

    try {
      const chosenIndex = claimed.turningPoints.findIndex(
        (p) => p.id === input.turningPointId,
      );
      const point = claimed.turningPoints[chosenIndex];
      if (!point) {
        throw new ApiError(
          400,
          "INVALID_TURNING_POINT",
          "Unknown turning point.",
        );
      }
      await spendLlmCall?.(input.llm.clientKey);
      const scenario = await generateStructured(
        storyChain,
        {
          step: "first_scenario",
          schema: scenarioSchema,
          system: STORY_SYSTEM,
          prompt: firstScenarioPrompt(
            claimed.leaderName,
            point,
            claimed.maxRounds,
          ),
          temperature: 0.8,
          maxOutputTokens: 2_500,
          abortSignal: input.llm.abortSignal,
        },
        { budget: input.llm.budget() },
      );
      const saved = await withDbRetry("save_first_round", () =>
        repo.saveFirstRound({
          id,
          requestId,
          chosenIndex,
          scenario: scenario.data,
        }),
      );
      return await claims.afterSave(saved, id, ownerId, requestId, "choose");
    } catch (error) {
      await claims.releaseQuietly(id, requestId, "choosing");
      throw error;
    }
  }

  async function playOut(
    ctx: StoryContext,
    decision: string,
    final: boolean,
    llm: LlmCallOptions,
  ) {
    const request = {
      system: STORY_SYSTEM,
      temperature: 0.8,
      maxOutputTokens: 2_500,
      abortSignal: llm.abortSignal,
    };
    await spendLlmCall?.(llm.clientKey);
    if (final) {
      const { data } = await generateStructured(
        storyChain,
        {
          ...request,
          step: "final_consequence",
          schema: finalConsequenceSchema,
          prompt: finalConsequencePrompt(ctx, decision),
        },
        { budget: llm.budget() },
      );
      return { data, next: data.ending ? { ending: data.ending } : null };
    }
    const { data } = await generateStructured(
      storyChain,
      {
        ...request,
        step: "consequence_next",
        schema: consequenceWithNextScenarioSchema,
        prompt: consequenceWithNextScenarioPrompt(ctx, decision),
      },
      { budget: llm.budget() },
    );
    return {
      data,
      next: data.nextScenario ? { scenario: data.nextScenario } : null,
    };
  }

  async function decide(input: DecideInput): Promise<PublicSession> {
    const { id, ownerId, requestId, expectedRound } = input;
    const decision = input.decision.trim();
    if (sanitizeDecision(decision).length < MIN_DECISION_LENGTH) {
      throw new ApiError(400, "INVALID_INPUT", "Describe your decision.");
    }

    const claimed = await claims.claim(
      id,
      ownerId,
      requestId,
      "decide",
      expectedRound,
    );
    if (!claimed) return claims.resolveMiss(id, ownerId, requestId, "decide");

    try {
      const rounds = await withDbRetry("rounds_get", () => repo.listRounds(id));
      const ctx = storyContext(claimed, rounds, expectedRound);
      const final = isFinalRound(expectedRound, claimed.maxRounds);
      const result = await playOut(ctx, decision, final, input.llm);

      const next = result.next;
      if (!result.data.decisionAccepted || !next) {
        const nudge = final
          ? FINAL_ROUND_NUDGE
          : (result.data.nudge ?? FINAL_ROUND_NUDGE);
        await claims.releaseQuietly(id, requestId, "awaiting_decision", nudge);
        throw rejected(nudge);
      }

      const saved = await withDbRetry("save_decision", () =>
        repo.saveDecision({
          id,
          requestId,
          round: expectedRound,
          decision,
          consequence: {
            outcome: result.data.outcome,
            metrics: result.data.metrics,
          },
          next,
        }),
      );
      return await claims.afterSave(saved, id, ownerId, requestId, "decide");
    } catch (error) {
      if (!isRejection(error)) {
        await claims.releaseQuietly(id, requestId, "awaiting_decision");
      }
      throw error;
    }
  }

  return { choose, decide };
}
