import { describe, expect, it, vi } from "vitest";
import { isTransientDbError, withDbRetry } from "@/server/db/retry";

const pgError = (code: string, message = "boom") =>
  Object.assign(new Error(message), { code });
/** Drizzle wraps driver errors: the pg error is the `cause`. */
const wrapped = (cause: unknown) =>
  Object.assign(new Error("Failed query: select 1"), { cause });

describe("withDbRetry", () => {
  it("retries once on a dead socket and returns the second result", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fn = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(wrapped(pgError("ECONNRESET")))
      .mockResolvedValueOnce(1);
    await expect(withDbRetry("t", fn, 0)).resolves.toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("retries at most once", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fn = vi
      .fn<() => Promise<number>>()
      .mockRejectedValue(new Error("Connection terminated unexpectedly"));
    await expect(withDbRetry("t", fn, 0)).rejects.toThrow("terminated");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry SQL errors or query timeouts (the statement may have run)", async () => {
    const sqlError = vi
      .fn<() => Promise<number>>()
      .mockRejectedValue(wrapped(pgError("23505", "duplicate key")));
    await expect(withDbRetry("t", sqlError, 0)).rejects.toThrow();
    expect(sqlError).toHaveBeenCalledTimes(1);
    expect(isTransientDbError(new Error("Query read timeout"))).toBe(false);
  });

  it("classifies connect timeouts and Neon shutdowns as transient", () => {
    expect(
      isTransientDbError(new Error("timeout exceeded when trying to connect")),
    ).toBe(true);
    expect(isTransientDbError(wrapped(pgError("57P01")))).toBe(true);
  });
});
