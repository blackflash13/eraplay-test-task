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

export function isFinalRound(round: number, maxRounds: number): boolean {
  return round >= maxRounds;
}

export type ClaimMiss = "IN_PROGRESS" | "STALE";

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
