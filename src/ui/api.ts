import type { PublicSession } from "@/core/session/game";

export type { PublicSession };

export type SessionSummary = {
  id: string;
  leaderName: string;
  status: PublicSession["status"];
  currentRound: number;
  maxRounds: number;
  updatedAt: string;
};

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly details: Record<string, unknown> = {},
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

export function toFailure(error: unknown): ApiFailure {
  if (error instanceof ApiFailure) return error;
  return new ApiFailure(0, "UNEXPECTED", "Something went wrong.", true);
}

async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers:
        body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch {
    throw new ApiFailure(
      0,
      "NETWORK",
      "Connection lost. Check your network and try again.",
      true,
    );
  }
  const data = (await response.json().catch(() => null)) as {
    error?: Record<string, unknown>;
  } | null;
  if (response.ok && data) return data as T;
  const { code, message, retryable, ...details } = data?.error ?? {};
  const retryAfter = Number(response.headers.get("retry-after"));
  throw new ApiFailure(
    response.status,
    typeof code === "string" ? code : `HTTP_${response.status}`,
    typeof message === "string" ? message : "Something went wrong.",
    typeof retryable === "boolean" ? retryable : response.status >= 502,
    details,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}

const sessionPath = (id: string) => `/api/sessions/${encodeURIComponent(id)}`;

export const api = {
  create: (leaderName: string, requestId: string, signal?: AbortSignal) =>
    request<{ session: PublicSession }>(
      "/api/sessions",
      { leaderName, requestId },
      signal,
    ),
  list: () => request<{ sessions: SessionSummary[] }>("/api/sessions"),
  get: (id: string) => request<{ session: PublicSession }>(sessionPath(id)),
  choose: (id: string, turningPointId: string, requestId: string) =>
    request<{ session: PublicSession }>(`${sessionPath(id)}/choose`, {
      turningPointId,
      requestId,
    }),
  decide: (
    id: string,
    decision: string,
    expectedRound: number,
    requestId: string,
  ) =>
    request<{ session: PublicSession }>(`${sessionPath(id)}/decide`, {
      decision,
      expectedRound,
      requestId,
    }),
};

export function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function describeFailure(failure: ApiFailure): string {
  if (failure.code === "DAILY_LIMIT" || failure.code === "CLIENT_DAILY_LIMIT") {
    return failure.message;
  }
  if (failure.status === 429) {
    return `Too many requests. Try again in ${failure.retryAfterSeconds ?? 60} s.`;
  }
  if (failure.code === "LLM_UNAVAILABLE" || failure.status === 503) {
    return "The storyteller is busy right now. Try again in a moment.";
  }
  if (failure.status === 504 || failure.code === "HTTP_504") {
    return "That took too long. Try again.";
  }
  return failure.message;
}
