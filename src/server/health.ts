import { pingDb } from "@/server/db/client";

export type DbStatus =
  | { status: "ok"; ms: number }
  | { status: "error" | "not_configured" };

/**
 * The DB check is memoized per instance: a public endpoint polled often must not keep
 * Neon awake (scale-to-zero) or burn its compute allowance. Do not attach an uptime
 * monitor to this route.
 */
const DB_CHECK_TTL_MS = 15_000;
let lastDbCheck: { at: number; value: DbStatus } | undefined;

export async function checkDb(configured: boolean): Promise<DbStatus> {
  if (!configured) return { status: "not_configured" };
  const now = Date.now();
  if (lastDbCheck && now - lastDbCheck.at < DB_CHECK_TTL_MS) {
    return lastDbCheck.value;
  }
  let value: DbStatus;
  try {
    value = { status: "ok", ms: await pingDb() };
  } catch (error) {
    console.error(
      JSON.stringify({ evt: "health_db_error", name: (error as Error).name }),
    );
    value = { status: "error" };
  }
  lastDbCheck = { at: now, value };
  return value;
}

/** Test hook: forget the memoized DB check. */
export function resetHealthCache() {
  lastDbCheck = undefined;
}
