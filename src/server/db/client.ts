import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/env";
import { describeDbError, withDbRetry } from "./retry";

function createDb(connectionString: string) {
  // A few connections per Fluid instance (concurrent requests share it); Neon's PgBouncer
  // multiplexes them cheaply, and max > 1 avoids head-of-line blocking behind one client.
  // Short idle timeout: Neon closes idle connections when it scales to zero.
  // query_timeout is client-side, so it works through PgBouncer (no startup parameter).
  const pool = new Pool({
    connectionString,
    max: 3,
    // Longer than a typical LLM call, so the write after it can reuse the connection.
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 8_000,
    keepAlive: true,
  });
  pool.on("error", (error) => {
    // Idle client died (frozen instance, Neon closed it); the pool drops it.
    console.error(
      JSON.stringify({ evt: "db_pool_error", ...describeDbError(error) }),
    );
  });
  // Releases idle clients before a Fluid Compute instance is suspended (no-op off Vercel).
  attachDatabasePool(pool);
  return drizzle({ client: pool });
}

export type Db = ReturnType<typeof createDb>;

const globalForDb = globalThis as typeof globalThis & { __db?: Db };

/** Module-level singleton (survives hot reload in dev). */
export function getDb(): Db {
  if (!globalForDb.__db) {
    const url = getEnv().DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not configured");
    globalForDb.__db = createDb(url);
  }
  return globalForDb.__db;
}

export async function pingDb(): Promise<number> {
  const started = performance.now();
  await withDbRetry("ping", () => getDb().execute(sql`select 1`));
  return Math.round(performance.now() - started);
}
