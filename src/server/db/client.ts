import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/env";

function createDb(connectionString: string) {
  // One connection per function instance; Neon's pooler multiplexes them.
  // Short idle timeout: Neon closes idle connections when it scales to zero.
  const pool = new Pool({
    connectionString,
    max: 1,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (error) => {
    console.error(
      JSON.stringify({ evt: "db_pool_error", message: error.message }),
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
  await getDb().execute(sql`select 1`);
  return Math.round(performance.now() - started);
}
