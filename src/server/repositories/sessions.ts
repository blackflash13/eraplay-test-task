import { and, asc, desc, eq, exists, lt, or, sql } from "drizzle-orm";
import { LOCK_SECONDS } from "@/core/limits";
import type { Ending, Scenario, StoredConsequence } from "@/core/schemas/story";
import type { TurningPoint } from "@/core/schemas/turning-points";
import type { SessionStatus } from "@/core/session/game";
import type { Db } from "@/server/db/client";
import {
  type RoundRow,
  rounds,
  type SessionRow,
  sessions,
} from "@/server/db/schema";

export type NewSession = {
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
      const [existing] = await db
        .select()
        .from(sessions)
        .where(
          and(eq(sessions.id, input.id), eq(sessions.ownerId, input.ownerId)),
        );
      if (!existing) throw new Error("Session insert returned no row");
      return existing;
    },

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

    async claim(input: {
      id: string;
      ownerId: string;
      expectedRound: number;
      expectedStatus: SessionStatus;
      requestId: string;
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

    async listRounds(sessionId: string): Promise<RoundRow[]> {
      return db
        .select()
        .from(rounds)
        .where(eq(rounds.sessionId, sessionId))
        .orderBy(asc(rounds.idx));
    },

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

function heldClaim(id: string, requestId: string) {
  return and(
    eq(sessions.id, id),
    eq(sessions.status, "generating"),
    eq(sessions.pendingRequestId, requestId),
  );
}

export type SessionRepository = ReturnType<typeof createSessionRepository>;
