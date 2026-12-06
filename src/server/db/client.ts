import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/env";
import { describeDbError, withDbRetry } from "./retry";

function createDb(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 8_000,
    keepAlive: true,
  });
  pool.on("error", (error) => {
    console.error(
      JSON.stringify({ evt: "db_pool_error", ...describeDbError(error) }),
    );
  });
  attachDatabasePool(pool);
  return drizzle({ client: pool });
}

export type Db = ReturnType<typeof createDb>;

const globalForDb = globalThis as typeof globalThis & { __db?: Db };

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
