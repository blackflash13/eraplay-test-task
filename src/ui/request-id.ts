export type Attempt = { key: string; requestId: string; reusable: boolean };

export type FailureLike = { status: number; code: string; retryable: boolean };

export function nextAttempt(
  last: Attempt | null,
  key: string,
  makeId: () => string,
): Attempt {
  if (last && last.key === key && last.reusable) {
    return { key, requestId: last.requestId, reusable: false };
  }
  return { key, requestId: makeId(), reusable: false };
}

export function isReusableFailure(failure: FailureLike): boolean {
  return (
    failure.retryable ||
    failure.status === 503 ||
    failure.code === "NETWORK" ||
    failure.code === "IN_PROGRESS"
  );
}
