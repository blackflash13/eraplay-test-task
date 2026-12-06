import { and, eq, sql } from "drizzle-orm";
import {
  type TurningPointsResult,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import type { Db } from "@/server/db/client";
import { leaderCache } from "@/server/db/schema";

export function createLeaderCache(db: Db, promptVersion: string) {
  return {
    async get(normalizedName: string): Promise<TurningPointsResult | null> {
      const [row] = await db
        .select({ payload: leaderCache.payload })
        .from(leaderCache)
        .where(
          and(
            eq(leaderCache.normalizedName, normalizedName),
            eq(leaderCache.promptVersion, promptVersion),
          ),
        );
      if (!row) return null;
      const parsed = turningPointsResultSchema.safeParse(row.payload);
      if (parsed.success) return parsed.data;
      console.error(JSON.stringify({ evt: "leader_cache_invalid_row" }));
      return null;
    },

    async put(
      normalizedName: string,
      payload: TurningPointsResult,
      model: string,
    ): Promise<void> {
      if (!normalizedName) return;
      await db
        .insert(leaderCache)
        .values({ normalizedName, promptVersion, payload, model })
        .onConflictDoUpdate({
          target: [leaderCache.normalizedName, leaderCache.promptVersion],
          set: { payload, model, createdAt: sql`now()` },
        });
    },
  };
}

export type LeaderCache = ReturnType<typeof createLeaderCache>;
