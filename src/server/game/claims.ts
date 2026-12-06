import {
  classifyClaimMiss,
  EXPECTED_STATUS,
  type GameAction,
  type PublicSession,
  type SessionStatus,
  toPublicSession,
} from "@/core/session/game";
import { withDbRetry } from "@/server/db/retry";
import type { SessionRepository } from "@/server/repositories/sessions";
import {
  FINAL_ROUND_NUDGE,
  inProgress,
  notFound,
  rejected,
  requestIdReused,
  stale,
} from "./errors";

export function createClaims(repo: SessionRepository) {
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

  async function resolveMiss(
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
      throw requestIdReused();
    }
    const miss = classifyClaimMiss({
      status: session.status,
      pendingRequestId: session.pendingRequestId,
      lockedUntil: session.lockedUntil,
      requestId,
      now: new Date(),
    });
    throw miss === "IN_PROGRESS" ? inProgress() : stale();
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

  function afterSave(
    saved: boolean,
    id: string,
    ownerId: string,
    requestId: string,
    action: GameAction,
  ) {
    return saved
      ? view(id, ownerId)
      : resolveMiss(id, ownerId, requestId, action);
  }

  return { view, claim, resolveMiss, releaseQuietly, afterSave };
}

export type Claims = ReturnType<typeof createClaims>;
