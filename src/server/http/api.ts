import { z } from "zod";
import { LlmUnavailableError } from "@/core/llm/generate-structured";
import { describeDbError } from "@/server/db/retry";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const NO_STORE = { "Cache-Control": "no-store" };

export function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function errorBody(error: ApiError) {
  return {
    error: {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...error.details,
    },
  };
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    const retryAfter = error.details.retryAfterSeconds;
    return json(
      errorBody(error),
      error.status,
      typeof retryAfter === "number"
        ? { "Retry-After": String(retryAfter) }
        : {},
    );
  }
  if (error instanceof LlmUnavailableError) {
    const apiError =
      error.code === "CONTENT_FILTERED"
        ? new ApiError(
            422,
            "CONTENT_FILTERED",
            "The story could not be generated for this input.",
          )
        : new ApiError(
            503,
            "LLM_UNAVAILABLE",
            "The storyteller is busy. Please try again.",
            error.retryable,
          );
    return json(errorBody(apiError), apiError.status);
  }
  const described = describeDbError(error);
  if (described.codes.includes("23505")) {
    return json(
      errorBody(
        new ApiError(
          409,
          "CONFLICT",
          "This step was already taken. Reload the session.",
        ),
      ),
      409,
    );
  }
  console.error(JSON.stringify({ evt: "api_unhandled_error", ...described }));
  return json(
    errorBody(
      new ApiError(
        500,
        "INTERNAL",
        "Something went wrong. Please try again.",
        true,
      ),
    ),
    500,
  );
}

const MAX_BODY_BYTES = 4_096;

export async function readJson<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send application/json.");
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "Request body is invalid.",
      false,
      {
        issues: parsed.error.issues.slice(0, 5).map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
    );
  }
  return parsed.data;
}

export function parseSessionId(id: string): string {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) {
    throw new ApiError(404, "NOT_FOUND", "Session not found.");
  }
  return parsed.data;
}
