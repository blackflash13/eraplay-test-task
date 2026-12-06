import { describe, expect, it } from "vitest";
import { firstScenarioPrompt } from "@/core/prompts/story";
import type { Scenario } from "@/core/schemas/story";
import type { TurningPoint } from "@/core/schemas/turning-points";
import {
  classifyClaimMiss,
  isFinalRound,
  type SessionView,
  toPublicSession,
} from "@/core/session/game";

const point = (id: string, spoiler: string): TurningPoint => ({
  id,
  year: 1998,
  title: "Joining Apple",
  context: "Apple is near bankruptcy.",
  stakes: "A stable career at Compaq.",
  whatActuallyHappened: spoiler,
  confidence: "high",
});

const scenario: Scenario = {
  title: "Day one",
  setting: "Cupertino",
  narrative: "x".repeat(120),
  stakeholders: ["Steve Jobs"],
  pressure: "Now",
  suggestedOptions: ["A", "B", "C"],
};

const session = (overrides: Partial<SessionView> = {}): SessionView => ({
  id: "s1",
  leaderName: "Tim Cook",
  status: "awaiting_decision",
  currentRound: 1,
  maxRounds: 3,
  chosenIndex: 0,
  turningPoints: [point("tp1", "SECRET-1"), point("tp2", "SECRET-2")],
  ending: null,
  lockedUntil: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

describe("toPublicSession", () => {
  it("never exposes the spoiler before the game ended", () => {
    const body = JSON.stringify(toPublicSession(session(), []));
    expect(body).not.toContain("SECRET");
    expect(body).not.toContain("confidence");
  });

  it("reveals only the chosen point's real outcome once ended", () => {
    const ended = toPublicSession(
      session({
        status: "ended",
        ending: { epilogue: "e", verdict: "v", historyComparison: "h" },
      }),
      [],
    );
    expect(ended.ending?.whatActuallyHappened).toBe("SECRET-1");
    expect(JSON.stringify(ended)).not.toContain("SECRET-2");
  });

  it("sums metrics across decided rounds", () => {
    const view = toPublicSession(session(), [
      {
        idx: 1,
        scenario,
        decision: "d",
        consequence: {
          outcome: "o",
          metrics: { reputation: 1, cash: -2, morale: 2 },
        },
      },
      {
        idx: 2,
        scenario,
        decision: "d",
        consequence: {
          outcome: "o",
          metrics: { reputation: 1, cash: 1, morale: -1 },
        },
      },
      { idx: 3, scenario, decision: null, consequence: null },
    ]);
    expect(view.metrics).toEqual({ reputation: 2, cash: -1, morale: 1 });
  });
});

describe("claim state machine", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const later = new Date("2026-12-06T12:01:00Z");
  const earlier = new Date("2026-12-06T11:59:00Z");

  it("same request still generating under a live lock → IN_PROGRESS", () => {
    expect(
      classifyClaimMiss({
        status: "generating",
        pendingRequestId: "r1",
        lockedUntil: later,
        requestId: "r1",
        now,
      }),
    ).toBe("IN_PROGRESS");
  });

  it("another request, an expired lock, or a moved-on session → STALE", () => {
    const base = { requestId: "r1", now };
    expect(
      classifyClaimMiss({
        ...base,
        status: "generating",
        pendingRequestId: "r2",
        lockedUntil: later,
      }),
    ).toBe("STALE");
    expect(
      classifyClaimMiss({
        ...base,
        status: "generating",
        pendingRequestId: "r1",
        lockedUntil: earlier,
      }),
    ).toBe("STALE");
    expect(
      classifyClaimMiss({
        ...base,
        status: "awaiting_decision",
        pendingRequestId: null,
        lockedUntil: null,
      }),
    ).toBe("STALE");
  });

  it("the server decides the final round", () => {
    expect(isFinalRound(2, 3)).toBe(false);
    expect(isFinalRound(3, 3)).toBe(true);
  });
});

describe("firstScenarioPrompt", () => {
  it("does not pass the spoiler to the story model", () => {
    const prompt = firstScenarioPrompt("Tim Cook", point("tp1", "SECRET-1"), 3);
    expect(prompt).not.toContain("SECRET");
    expect(prompt).toContain("round 1 of 3");
  });
});
