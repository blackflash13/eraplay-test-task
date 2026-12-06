import { pingDb } from "@/server/db/client";
import { describeDbError } from "@/server/db/retry";

export type DbStatus =
  | { status: "ok"; ms: number }
  | { status: "error" | "not_configured" };

/**
 * The DB check is memoized per instance: a public endpoint polled often must not keep
 * Neon awake (scale-to-zero) or burn its compute allowance. Do not attach an uptime
 * monitor to this route. The in-flight promise is shared, so concurrent requests after
 * expiry trigger a single ping.
 */
const DB_CHECK_TTL_MS = 15_000;
let lastDbCheck: { at: number; value: Promise<DbStatus> } | undefined;

async function ping(): Promise<DbStatus> {
  try {
    return { status: "ok", ms: await pingDb() };
  } catch (error) {
    console.error(
      JSON.stringify({ evt: "health_db_error", ...describeDbError(error) }),
    );
    return { status: "error" };
  }
}

export function checkDb(configured: boolean): Promise<DbStatus> {
  if (!configured) return Promise.resolve({ status: "not_configured" });
  const now = Date.now();
  if (!lastDbCheck || now - lastDbCheck.at >= DB_CHECK_TTL_MS) {
    lastDbCheck = { at: now, value: ping() };
  }
  return lastDbCheck.value;
}

/** Test hook: forget the memoized DB check. */
export function resetHealthCache() {
  lastDbCheck = undefined;
}
