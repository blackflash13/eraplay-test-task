import { and, asc, desc, eq, exists, lt, or, sql } from "drizzle-orm";
import type { Ending, Scenario, StoredConsequence } from "@/core/schemas/story";
import type { TurningPoint } from "@/core/schemas/turning-points";
import { LOCK_SECONDS, type SessionStatus } from "@/core/session/game";
import type { Db } from "@/server/db/client";
import {
  type RoundRow,
  rounds,
  type SessionRow,
  sessions,
} from "@/server/db/schema";

export type NewSession = {
  /** App-generated, so a retried insert after a lost reply cannot create a duplicate. */
  id: string;
  ownerId: string;
  leaderInput: string;
  leaderName: string;
  turningPoints: TurningPoint[];
};

export function createSessionRepository(db: Db) {
  return {
    async create(input: NewSession): Promise<SessionRow> {
      const [row] = await db
        .insert(sessions)
        .values(input)
        .onConflictDoNothing({ target: sessions.id })
        .returning();
      if (row) return row;
      // A retry after a committed insert whose reply was lost: return the existing row.
      const [existing] = await db
        .select()
        .from(sessions)
        .where(
          and(eq(sessions.id, input.id), eq(sessions.ownerId, input.ownerId)),
        );
      if (!existing) throw new Error("Session insert returned no row");
      return existing;
    },

    /** Session + its rounds in ONE query (LEFT JOIN), scoped by owner. */
    async getWithRounds(
      id: string,
      ownerId: string,
    ): Promise<{ session: SessionRow; rounds: RoundRow[] } | null> {
      const rows = await db
        .select({ session: sessions, round: rounds })
        .from(sessions)
        .leftJoin(rounds, eq(rounds.sessionId, sessions.id))
        .where(and(eq(sessions.id, id), eq(sessions.ownerId, ownerId)))
        .orderBy(asc(rounds.idx));
      const first = rows[0];
      if (!first) return null;
      return {
        session: first.session,
        rounds: rows.flatMap((r) => (r.round ? [r.round] : [])),
      };
    },

    /**
     * Claims the session for one generation with a single conditional UPDATE: the expected
     * round and status, or an abandoned claim (generating with an expired lock). Returns the
     * claimed row, or null when another state wins (replay / in progress / stale).
     */
    async claim(input: {
      id: string;
      ownerId: string;
      expectedRound: number;
      expectedStatus: SessionStatus;
      requestId: string;
      /** On a retried claim: our own claim may have committed before the reply was lost. */
      allowOwnPending?: boolean;
    }): Promise<SessionRow | null> {
      const ownPending = input.allowOwnPending
        ? and(
            eq(sessions.status, "generating"),
            eq(sessions.pendingRequestId, input.requestId),
          )
        : undefined;
      const [row] = await db
        .update(sessions)
        .set({
          status: "generating",
          pendingRequestId: input.requestId,
          lockedUntil: sql`now() + make_interval(secs => ${LOCK_SECONDS})`,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(sessions.id, input.id),
            eq(sessions.ownerId, input.ownerId),
            eq(sessions.currentRound, input.expectedRound),
            // A request id that already produced a result or a rejection never claims again:
            // that is a replay (stored result, no LLM call) or a reused id (409).
            sql`${sessions.rejectedRequestId} is distinct from ${input.requestId}`,
            sql`not ${exists(
              db
                .select({ one: sql`1` })
                .from(rounds)
                .where(
                  and(
                    eq(rounds.sessionId, input.id),
                    or(
                      eq(rounds.requestId, input.requestId),
                      eq(rounds.decisionRequestId, input.requestId),
                    ),
                  ),
                ),
            )}`,
            or(
              eq(sessions.status, input.expectedStatus),
              and(
                eq(sessions.status, "generating"),
                lt(sessions.lockedUntil, sql`now()`),
              ),
              ownPending,
            ),
          ),
        )
        .returning();
      return row ?? null;
    },

    /**
     * Undo a claim after an LLM error or a rejected decision (only our own claim).
     * A rejection is remembered so its replay returns the same 422 without an LLM call.
     */
    async release(input: {
      id: string;
      requestId: string;
      status: SessionStatus;
      rejectedNudge?: string;
    }): Promise<void> {
      await db
        .update(sessions)
        .set({
          status: input.status,
          pendingRequestId: null,
          lockedUntil: null,
          ...(input.rejectedNudge !== undefined
            ? {
                rejectedRequestId: input.requestId,
                rejectedNudge: input.rejectedNudge,
              }
            : {}),
        })
        .where(
          and(
            eq(sessions.id, input.id),
            eq(sessions.pendingRequestId, input.requestId),
            eq(sessions.status, "generating"),
          ),
        );
    },

    /** Where (if anywhere) this request id already left a result in the session. */
    async findRequest(
      sessionId: string,
      requestId: string,
    ): Promise<{ createdRound: number | null; decidedRound: number | null }> {
      const rows = await db
        .select({
          idx: rounds.idx,
          requestId: rounds.requestId,
          decisionRequestId: rounds.decisionRequestId,
        })
        .from(rounds)
        .where(
          and(
            eq(rounds.sessionId, sessionId),
            or(
              eq(rounds.requestId, requestId),
              eq(rounds.decisionRequestId, requestId),
            ),
          ),
        );
      return {
        createdRound: rows.find((r) => r.requestId === requestId)?.idx ?? null,
        decidedRound:
          rows.find((r) => r.decisionRequestId === requestId)?.idx ?? null,
      };
    },

    /** Rounds only (the claim already returned the session row). */
    async listRounds(sessionId: string): Promise<RoundRow[]> {
      return db
        .select()
        .from(rounds)
        .where(eq(rounds.sessionId, sessionId))
        .orderBy(asc(rounds.idx));
    },

    /** Stores round 1 and moves the session to awaiting_decision – only if we still hold the claim. */
    async saveFirstRound(input: {
      id: string;
      requestId: string;
      chosenIndex: number;
      scenario: Scenario;
    }): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [owned] = await tx
          .update(sessions)
          .set({
            status: "awaiting_decision",
            currentRound: 1,
            chosenIndex: input.chosenIndex,
            pendingRequestId: null,
            lockedUntil: null,
          })
          .where(heldClaim(input.id, input.requestId))
          .returning({ id: sessions.id });
        if (!owned) return false;
        await tx.insert(rounds).values({
          sessionId: input.id,
          idx: 1,
          scenario: input.scenario,
          requestId: input.requestId,
        });
        return true;
      });
    },

    /** Stores a decided round plus the next round or the ending – only if we still hold the claim. */
    async saveDecision(input: {
      id: string;
      requestId: string;
      round: number;
      decision: string;
      consequence: StoredConsequence;
      next: { scenario: Scenario } | { ending: Ending };
    }): Promise<boolean> {
      return db.transaction(async (tx) => {
        const ended = "ending" in input.next;
        const [owned] = await tx
          .update(sessions)
          .set({
            status: ended ? "ended" : "awaiting_decision",
            currentRound: ended ? input.round : input.round + 1,
            ending: "ending" in input.next ? input.next.ending : null,
            pendingRequestId: null,
            lockedUntil: null,
          })
          .where(heldClaim(input.id, input.requestId))
          .returning({ id: sessions.id });
        if (!owned) return false;
        await tx
          .update(rounds)
          .set({
            decision: input.decision,
            consequence: input.consequence,
            decisionRequestId: input.requestId,
          })
          .where(
            and(eq(rounds.sessionId, input.id), eq(rounds.idx, input.round)),
          );
        if ("scenario" in input.next) {
          await tx.insert(rounds).values({
            sessionId: input.id,
            idx: input.round + 1,
            scenario: input.next.scenario,
            requestId: input.requestId,
          });
        }
        return true;
      });
    },

    /** "My sessions" list: light columns only, newest first. */
    async listByOwner(ownerId: string, limit = 20) {
      return db
        .select({
          id: sessions.id,
          leaderName: sessions.leaderName,
          status: sessions.status,
          currentRound: sessions.currentRound,
          maxRounds: sessions.maxRounds,
          updatedAt: sessions.updatedAt,
        })
        .from(sessions)
        .where(eq(sessions.ownerId, ownerId))
        .orderBy(desc(sessions.updatedAt))
        .limit(limit);
    },
  };
}

/** The writer must still hold the claim it made (a lock that expired may have been re-claimed). */
function heldClaim(id: string, requestId: string) {
  return and(
    eq(sessions.id, id),
    eq(sessions.status, "generating"),
    eq(sessions.pendingRequestId, requestId),
  );
}

export type SessionRepository = ReturnType<typeof createSessionRepository>;
