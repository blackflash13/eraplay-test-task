import { describe, expect, it } from "vitest";
import { isReusableFailure, nextAttempt } from "@/ui/request-id";

let counter = 0;
const makeId = () => `id-${++counter}`;

describe("requestId reuse rule", () => {
  it("reuses the id only for the same submission after a reusable failure", () => {
    const first = nextAttempt(null, "decide:1:outsource", makeId);
    const retried = nextAttempt(
      { ...first, reusable: true },
      "decide:1:outsource",
      makeId,
    );
    expect(retried.requestId).toBe(first.requestId);
  });

  it("issues a new id when the text changes, even after a reusable failure", () => {
    const first = nextAttempt(null, "decide:1:outsource", makeId);
    const edited = nextAttempt(
      { ...first, reusable: true },
      "decide:1:liquidate",
      makeId,
    );
    expect(edited.requestId).not.toBe(first.requestId);
  });

  it("issues a new id for the same text after a rejection (not reusable)", () => {
    const first = nextAttempt(null, "decide:1:asdf", makeId);
    const again = nextAttempt(first, "decide:1:asdf", makeId);
    expect(again.requestId).not.toBe(first.requestId);
  });

  it("classifies failures", () => {
    const f = (status: number, code: string, retryable = false) => ({
      status,
      code,
      retryable,
    });
    expect(isReusableFailure(f(0, "NETWORK", true))).toBe(true);
    expect(isReusableFailure(f(503, "LLM_UNAVAILABLE"))).toBe(true);
    expect(isReusableFailure(f(409, "IN_PROGRESS"))).toBe(true);
    expect(isReusableFailure(f(422, "DECISION_REJECTED"))).toBe(false);
    expect(isReusableFailure(f(409, "STALE"))).toBe(false);
  });
});
