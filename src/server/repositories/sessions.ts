import { and, asc, desc, eq } from "drizzle-orm";
import type { TurningPoint } from "@/core/schemas/turning-points";
import type { Db } from "@/server/db/client";
import {
  type RoundRow,
  rounds,
  type SessionRow,
  sessions,
} from "@/server/db/schema";

export type NewSession = {
  ownerId: string;
  leaderInput: string;
  leaderName: string;
  turningPoints: TurningPoint[];
};

export function createSessionRepository(db: Db) {
  return {
    async create(input: NewSession): Promise<SessionRow> {
      const [row] = await db.insert(sessions).values(input).returning();
      if (!row) throw new Error("Session insert returned no row");
      return row;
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

export type SessionRepository = ReturnType<typeof createSessionRepository>;
