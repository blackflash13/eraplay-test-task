import { randomUUID } from "node:crypto";
import { MIN_DECISION_LENGTH } from "@/core/limits";
import {
  type Budget,
  generateStructured,
  type LlmLink,
} from "@/core/llm/generate-structured";
import {
  consequenceWithNextScenarioPrompt,
  finalConsequencePrompt,
  firstScenarioPrompt,
  STORY_SYSTEM,
  type StoryContext,
  sanitizeDecision,
} from "@/core/prompts/story";
import {
  TURNING_POINTS_SYSTEM,
  turningPointsPrompt,
} from "@/core/prompts/turning-points";
import {
  consequenceWithNextScenarioSchema,
  finalConsequenceSchema,
  scenarioSchema,
} from "@/core/schemas/story";
import {
  selectTurningPoints,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import {
  classifyClaimMiss,
  EXPECTED_STATUS,
  type GameAction,
  isFinalRound,
  type PublicSession,
  type SessionStatus,
  toPublicSession,
} from "@/core/session/game";
import { withDbRetry } from "@/server/db/retry";
import { ApiError } from "@/server/http/api";
import type { SessionRepository } from "@/server/repositories/sessions";

export type GameDeps = {
  repo: SessionRepository;
  factsChain: LlmLink[];
  storyChain: LlmLink[];
  warmDb?: () => Promise<unknown>;
};

export type LlmCallOptions = {
  budget: () => Budget;
  abortSignal?: AbortSignal;
};

const REFUSAL_CODES = {
  unknown: "UNKNOWN_LEADER",
  not_business_leader: "NOT_BUSINESS_LEADER",
  ambiguous: "AMBIGUOUS",
  insufficient: "NOT_ENOUGH_FACTS",
} as const;

const REFUSAL_MESSAGES = {
  unknown: "We could not find a business leader with that name.",
  not_business_leader: "That person is not primarily a business leader.",
  ambiguous: "Several business leaders match that name. Pick one.",
  insufficient:
    "We could not find enough well-documented turning points. Try another leader.",
} as const;

const FINAL_ROUND_NUDGE =
  "That is not a decision the story can follow. Describe what you do as the leader.";

const notFound = () => new ApiError(404, "NOT_FOUND", "Session not found.");
const stale = () =>
  new ApiError(409, "STALE", "The game has moved on. Reload the session.");
const rejected = (nudge: string) =>
  new ApiError(422, "DECISION_REJECTED", nudge, false, { nudge });

export function createGameService({
  repo,
  factsChain,
  storyChain,
  warmDb,
}: GameDeps) {
  async function load(id: string, ownerId: string) {
    const found = await withDbRetry("session_get", () =>
      repo.getWithRounds(id, ownerId),
    );
    if (!found) throw notFound();
    return found;
  }

  async function view(id: string, ownerId: string): Promise<PublicSession> {
    const { session, rounds } = await load(id, ownerId);
    return toPublicSession(session, rounds);
  }

  async function resolveClaimMiss(
    id: string,
    ownerId: string,
    requestId: string,
    action: GameAction,
  ): Promise<PublicSession> {
    const [{ session, rounds }, found] = await Promise.all([
      load(id, ownerId),
      withDbRetry("find_request", () => repo.findRequest(id, requestId)),
    ]);
    const replay =
      action === "choose"
        ? found.createdRound === 1
        : found.decidedRound !== null;
    if (replay) return toPublicSession(session, rounds);
    if (action === "decide" && session.rejectedRequestId === requestId) {
      throw rejected(session.rejectedNudge ?? FINAL_ROUND_NUDGE);
    }
    if (found.createdRound !== null || found.decidedRound !== null) {
      throw new ApiError(
        409,
        "REQUEST_ID_REUSED",
        "This request id was already used for another step. Send a new one.",
      );
    }
    const miss = classifyClaimMiss({
      status: session.status,
      pendingRequestId: session.pendingRequestId,
      lockedUntil: session.lockedUntil,
      requestId,
      now: new Date(),
    });
    throw miss === "IN_PROGRESS"
      ? new ApiError(
          409,
          "IN_PROGRESS",
          "Still writing the story. Check again shortly.",
          true,
        )
      : stale();
  }

  function claim(
    id: string,
    ownerId: string,
    requestId: string,
    action: GameAction,
    expectedRound: number,
  ) {
    return withDbRetry("session_claim", (attempt) =>
      repo.claim({
        id,
        ownerId,
        expectedRound,
        expectedStatus: EXPECTED_STATUS[action],
        requestId,
        allowOwnPending: attempt > 0,
      }),
    );
  }

  async function releaseQuietly(
    id: string,
    requestId: string,
    status: SessionStatus,
    rejectedNudge?: string,
  ) {
    try {
      await withDbRetry("session_release", () =>
        repo.release({ id, requestId, status, rejectedNudge }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({ evt: "release_failed", name: (error as Error).name }),
      );
    }
  }

  async function afterSave(
    saved: boolean,
    id: string,
    ownerId: string,
    requestId: string,
    action: GameAction,
  ) {
    return saved
      ? view(id, ownerId)
      : resolveClaimMiss(id, ownerId, requestId, action);
  }

  return {
    view,

    list: (ownerId: string) =>
      withDbRetry("session_list", () => repo.listByOwner(ownerId)),

    async create(input: {
      ownerId: string;
      leaderInput: string;
      requestId?: string;
      llm: LlmCallOptions;
    }): Promise<PublicSession> {
      const { requestId } = input;
      if (requestId) {
        const existing = await withDbRetry("session_replay", () =>
          repo.getWithRounds(requestId, input.ownerId),
        );
        if (existing) return toPublicSession(existing.session, existing.rounds);
      }
      const warm = requestId ? undefined : warmDb?.().catch(() => undefined);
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
      const selection = selectTurningPoints(result.data);
      if (selection.kind === "refused") {
        throw new ApiError(
          422,
          REFUSAL_CODES[selection.reason],
          REFUSAL_MESSAGES[selection.reason],
          false,
          selection.reason === "ambiguous"
            ? { candidates: selection.candidates }
            : {},
        );
      }
      await warm;
      const sessionInput = {
        id: requestId ?? randomUUID(),
        ownerId: input.ownerId,
        leaderInput: input.leaderInput,
        leaderName: selection.leaderName,
        turningPoints: selection.points,
      };
      const session = await withDbRetry("session_create", () =>
        repo.create(sessionInput),
      );
      return toPublicSession(session, []);
    },

    async choose(input: {
      id: string;
      ownerId: string;
      turningPointId: string;
      requestId: string;
      llm: LlmCallOptions;
    }): Promise<PublicSession> {
      const { id, ownerId, requestId } = input;
      const claimed = await claim(id, ownerId, requestId, "choose", 0);
      if (!claimed) return resolveClaimMiss(id, ownerId, requestId, "choose");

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
        return await afterSave(saved, id, ownerId, requestId, "choose");
      } catch (error) {
        await releaseQuietly(id, requestId, "choosing");
        throw error;
      }
    },

    async decide(input: {
      id: string;
      ownerId: string;
      decision: string;
      requestId: string;
      expectedRound: number;
      llm: LlmCallOptions;
    }): Promise<PublicSession> {
      const { id, ownerId, requestId, expectedRound } = input;
      const decision = sanitizeDecision(input.decision);
      if (decision.length < MIN_DECISION_LENGTH) {
        throw new ApiError(400, "INVALID_INPUT", "Describe your decision.");
      }

      const claimed = await claim(
        id,
        ownerId,
        requestId,
        "decide",
        expectedRound,
      );
      if (!claimed) return resolveClaimMiss(id, ownerId, requestId, "decide");

      try {
        const rounds = await withDbRetry("rounds_get", () =>
          repo.listRounds(id),
        );
        const point =
          claimed.chosenIndex === null
            ? undefined
            : claimed.turningPoints[claimed.chosenIndex];
        const current = rounds.find((r) => r.idx === expectedRound);
        if (!point || !current) throw notFound();

        const ctx: StoryContext = {
          leaderName: claimed.leaderName,
          turningPoint: point,
          transcript: rounds
            .filter((r) => r.idx < expectedRound && r.decision && r.consequence)
            .map((r) => ({
              scenarioTitle: r.scenario.title,
              decision: r.decision ?? "",
              outcome: r.consequence?.outcome ?? "",
            })),
          currentScenario: current.scenario,
          round: expectedRound,
          maxRounds: claimed.maxRounds,
        };
        const request = {
          system: STORY_SYSTEM,
          temperature: 0.8,
          maxOutputTokens: 2_500,
          abortSignal: input.llm.abortSignal,
        };
        const final = isFinalRound(expectedRound, claimed.maxRounds);

        const result = final
          ? await generateStructured(
              storyChain,
              {
                ...request,
                step: "final_consequence",
                schema: finalConsequenceSchema,
                prompt: finalConsequencePrompt(ctx, decision),
              },
              { budget: input.llm.budget() },
            ).then(({ data }) => ({
              data,
              next: data.ending ? { ending: data.ending } : null,
            }))
          : await generateStructured(
              storyChain,
              {
                ...request,
                step: "consequence_next",
                schema: consequenceWithNextScenarioSchema,
                prompt: consequenceWithNextScenarioPrompt(ctx, decision),
              },
              { budget: input.llm.budget() },
            ).then(({ data }) => ({
              data,
              next: data.nextScenario ? { scenario: data.nextScenario } : null,
            }));

        const next = result.next;
        if (!result.data.decisionAccepted || !next) {
          const nudge = final
            ? FINAL_ROUND_NUDGE
            : (result.data.nudge ?? FINAL_ROUND_NUDGE);
          await releaseQuietly(id, requestId, "awaiting_decision", nudge);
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
        return await afterSave(saved, id, ownerId, requestId, "decide");
      } catch (error) {
        if (
          !(error instanceof ApiError && error.code === "DECISION_REJECTED")
        ) {
          await releaseQuietly(id, requestId, "awaiting_decision");
        }
        throw error;
      }
    },
  };
}

export type GameService = ReturnType<typeof createGameService>;
