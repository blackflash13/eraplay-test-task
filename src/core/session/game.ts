import type {
  Ending,
  Metrics,
  Scenario,
  StoredConsequence,
} from "../schemas/story";
import {
  type TurningPoint,
  toPublicTurningPoint,
} from "../schemas/turning-points";

/**
 * Session state machine (pure). Transitions:
 *   choosing --choose--> generating --ok--> awaiting_decision (round 1)
 *   awaiting_decision --decide--> generating --ok--> awaiting_decision (round+1) | ended
 *   generating --LLM error / rejected decision--> previous status (lock released)
 *   generating with an expired lock can be claimed again (crashed function).
 */
export type SessionStatus =
  | "choosing"
  | "awaiting_decision"
  | "generating"
  | "ended";

export type GameAction = "choose" | "decide";

export const EXPECTED_STATUS: Record<GameAction, SessionStatus> = {
  choose: "choosing",
  decide: "awaiting_decision",
};

/** Lock > maxDuration (60 s) > LLM budget (≤ 45 s). */
export const LOCK_SECONDS = 90;

export function isFinalRound(round: number, maxRounds: number): boolean {
  return round >= maxRounds;
}

export type ClaimMiss = "IN_PROGRESS" | "STALE";

/**
 * Why a conditional claim matched no row (after the replay lookup found nothing):
 * the same request is still generating under a live lock → IN_PROGRESS (poll);
 * anything else (other request, other round, ended) → STALE (re-read the session).
 */
export function classifyClaimMiss(input: {
  status: SessionStatus;
  pendingRequestId: string | null;
  lockedUntil: Date | null;
  requestId: string;
  now: Date;
}): ClaimMiss {
  const live =
    input.status === "generating" &&
    input.lockedUntil !== null &&
    input.lockedUntil > input.now;
  return live && input.pendingRequestId === input.requestId
    ? "IN_PROGRESS"
    : "STALE";
}

export function sumMetrics(
  consequences: (StoredConsequence | null)[],
): Metrics {
  const total: Metrics = { reputation: 0, cash: 0, morale: 0 };
  for (const c of consequences) {
    if (!c) continue;
    total.reputation += c.metrics.reputation;
    total.cash += c.metrics.cash;
    total.morale += c.metrics.morale;
  }
  return total;
}

export type SessionView = {
  id: string;
  leaderName: string;
  status: SessionStatus;
  currentRound: number;
  maxRounds: number;
  chosenIndex: number | null;
  turningPoints: TurningPoint[];
  ending: Ending | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type RoundView = {
  idx: number;
  scenario: Scenario;
  decision: string | null;
  consequence: StoredConsequence | null;
};

/**
 * A "generating" session whose lock expired (crashed function, lost write) is not
 * generating any more: report the status the player can act on, so the UI re-submits
 * instead of polling forever. The claim accepts that re-submit.
 */
export function effectiveStatus(
  session: Pick<SessionView, "status" | "lockedUntil" | "currentRound">,
  now: Date,
): SessionStatus {
  if (
    session.status === "generating" &&
    (!session.lockedUntil || session.lockedUntil <= now)
  ) {
    return session.currentRound === 0 ? "choosing" : "awaiting_decision";
  }
  return session.status;
}

/**
 * The one DTO used by every API response (and later the page): the "what actually
 * happened" spoiler is revealed only for the chosen point, and only once the game ended.
 */
export function toPublicSession(
  session: SessionView,
  rounds: RoundView[],
  now: Date = new Date(),
) {
  const ended = session.status === "ended";
  const chosen =
    session.chosenIndex === null
      ? null
      : (session.turningPoints[session.chosenIndex] ?? null);
  return {
    id: session.id,
    leaderName: session.leaderName,
    status: effectiveStatus(session, now),
    currentRound: session.currentRound,
    maxRounds: session.maxRounds,
    turningPoints: session.turningPoints.map(toPublicTurningPoint),
    chosenTurningPointId: chosen?.id ?? null,
    rounds: rounds.map((r) => ({
      idx: r.idx,
      scenario: r.scenario,
      decision: r.decision,
      consequence: r.consequence,
    })),
    metrics: sumMetrics(rounds.map((r) => r.consequence)),
    ending:
      ended && session.ending
        ? {
            ...session.ending,
            whatActuallyHappened: chosen?.whatActuallyHappened ?? null,
          }
        : null,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export type PublicSession = ReturnType<typeof toPublicSession>;
