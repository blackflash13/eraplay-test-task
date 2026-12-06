import type { TurningPointsSelection } from "@/core/schemas/turning-points";
import { ApiError } from "@/server/http/api";

type Refusal = Extract<TurningPointsSelection, { kind: "refused" }>;

const REFUSAL_CODES = {
  unknown: "UNKNOWN_LEADER",
  not_business_leader: "NOT_BUSINESS_LEADER",
  ambiguous: "AMBIGUOUS",
  insufficient: "NOT_ENOUGH_FACTS",
} as const;

const REFUSAL_MESSAGES = {
  unknown:
    "We could not find a well-known business leader with that name. Check the spelling or try one of the examples.",
  not_business_leader:
    "Turning Points is about business careers, and that person is not primarily a business leader. Try a CEO or founder, for example Tim Cook or Indra Nooyi.",
  ambiguous: "Several business leaders match that name. Pick one.",
  insufficient:
    "We could not find enough well-documented turning points. Try another leader.",
} as const;

export const FINAL_ROUND_NUDGE =
  "That is not a decision the story can follow. Describe what you do as the leader.";

export const notFound = () =>
  new ApiError(404, "NOT_FOUND", "Session not found.");

export const stale = () =>
  new ApiError(409, "STALE", "The game has moved on. Reload the session.");

export const inProgress = () =>
  new ApiError(
    409,
    "IN_PROGRESS",
    "Still writing the story. Check again shortly.",
    true,
  );

export const requestIdReused = () =>
  new ApiError(
    409,
    "REQUEST_ID_REUSED",
    "This request id was already used for another step. Send a new one.",
  );

export const rejected = (nudge: string) =>
  new ApiError(422, "DECISION_REJECTED", nudge, false, { nudge });

export const isRejection = (error: unknown) =>
  error instanceof ApiError && error.code === "DECISION_REJECTED";

export const refusal = (selection: Refusal) =>
  new ApiError(
    422,
    REFUSAL_CODES[selection.reason],
    REFUSAL_MESSAGES[selection.reason],
    false,
    selection.reason === "ambiguous"
      ? { candidates: selection.candidates }
      : {},
  );
