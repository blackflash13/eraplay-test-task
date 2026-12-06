/**
 * One retry for *connection-level* DB failures: a socket that died while the Fluid
 * instance was frozen, Neon closing idle connections or resuming from scale-to-zero,
 * or a connect timeout. Most fail before the statement runs, but a reset can also arrive
 * after a commit – so only wrap operations that are safe to repeat (reads, conditional
 * writes guarded by our own request id). `fn` gets the attempt number (0, 1) so a
 * retried claim can recognise its own committed claim. Query timeouts and SQL errors
 * are not retried.
 */
const TRANSIENT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  // Postgres: connection exceptions (class 08) and admin/crash shutdown (57P0x).
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "57P01",
  "57P02",
  "57P03",
]);

const TRANSIENT_MESSAGE =
  /connection terminated|timeout exceeded when trying to connect|client has encountered a connection error|server closed the connection|terminating connection/i;

const RETRY_DELAY_MS = 250;

/** Walks the `cause` chain: Drizzle wraps the pg error in DrizzleQueryError. */
function* errorChain(error: unknown): Generator<unknown> {
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    yield e;
    e = (e as { cause?: unknown }).cause;
  }
}

export function isTransientDbError(error: unknown): boolean {
  for (const e of errorChain(error)) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && TRANSIENT_CODES.has(code)) return true;
    if (e instanceof Error && TRANSIENT_MESSAGE.test(e.message)) return true;
  }
  return false;
}

/** Safe to log: error class names and codes only (no SQL, parameters or URLs). */
export function describeDbError(error: unknown): {
  names: string[];
  codes: string[];
} {
  const names: string[] = [];
  const codes: string[] = [];
  for (const e of errorChain(error)) {
    if (e instanceof Error) names.push(e.name);
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") codes.push(code);
  }
  return { names, codes };
}

export async function withDbRetry<T>(
  label: string,
  fn: (attempt: number) => Promise<T>,
  delayMs = RETRY_DELAY_MS,
): Promise<T> {
  try {
    return await fn(0);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    console.warn(
      JSON.stringify({ evt: "db_retry", label, ...describeDbError(error) }),
    );
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return fn(1);
  }
}
