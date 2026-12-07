import { lt, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { rateLimits } from "@/server/db/schema";

export function createRateLimiter(db: Db) {
  return {
    async consume(key: string, windowStart: Date): Promise<number> {
      const [row] = await db
        .insert(rateLimits)
        .values({ key, windowStart, count: 1 })
        .onConflictDoUpdate({
          target: [rateLimits.key, rateLimits.windowStart],
          set: { count: sql`${rateLimits.count} + 1` },
        })
        .returning({ count: rateLimits.count });
      return row?.count ?? 0;
    },
    async prune(before: Date): Promise<void> {
      await db.delete(rateLimits).where(lt(rateLimits.windowStart, before));
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;
