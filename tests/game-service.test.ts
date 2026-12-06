import { randomUUID } from "node:crypto";
import { MockLanguageModelV4 } from "ai/test";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmLink } from "@/core/llm/generate-structured";
import { sessions } from "@/server/db/schema";
import { createGameService } from "@/server/game/service";
import type { ApiError } from "@/server/http/api";
import { createSessionRepository } from "@/server/repositories/sessions";

const url = process.env.TEST_DATABASE_URL;

const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

type Step = unknown | Error;

function fakeLink(
  queue: Step[],
  before?: () => Promise<void>,
): LlmLink & { calls: () => number } {
  let calls = 0;
  const doGenerate = (async () => {
    const step = queue[Math.min(calls++, queue.length - 1)];
    await before?.();
    if (step instanceof Error) throw step;
    return {
      content: [{ type: "text" as const, text: JSON.stringify(step) }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage,
      warnings: [],
    };
  }) as unknown as ConstructorParameters<
    typeof MockLanguageModelV4
  >[0] extends infer O
    ? O extends { doGenerate?: infer D }
      ? D
      : never
    : never;
  return {
    id: "fake",
    model: new MockLanguageModelV4({ doGenerate }),
    calls: () => calls,
  };
}

const tp = (year: number, title: string) => ({
  id: `m${year}`,
  year,
  title,
  context: "Apple is weeks from bankruptcy and needs operational discipline.",
  stakes: "A safe career at Compaq versus a sinking ship.",
  whatActuallyHappened: `SPOILER ${year}: he did it and it worked.`,
  confidence: "high",
});
const facts = {
  status: "ok",
  canonicalName: "Tim Cook",
  candidates: null,
  points: [
    tp(1998, "Joining Apple"),
    tp(2011, "Becoming CEO"),
    tp(2016, "FBI case"),
  ],
};
const scenario = {
  title: "Day one at Apple",
  setting: "Cupertino, 1998",
  narrative:
    "You walk into a company with months of unsold inventory, unhappy suppliers and a CEO who wants miracles by spring.",
  stakeholders: ["Steve Jobs"],
  pressure: "Cash runs out in 90 days.",
  suggestedOptions: ["Outsource", "Liquidate", "Wait"],
};
const outcome =
  "Your move lands hard: suppliers renegotiate, the warehouses empty and the board finally breathes again.";
const metrics = { reputation: 1, cash: 1, morale: -1 };
const accepted = {
  decisionAccepted: true,
  nudge: null,
  outcome,
  metrics,
  nextScenario: scenario,
};
const final = {
  decisionAccepted: true,
  nudge: null,
  outcome,
  metrics,
  ending: {
    epilogue:
      "Apple survives the winter and ships the iMac on time with healthy margins.",
    verdict: "Disciplined and decisive.",
    historyComparison:
      "Like the real Cook, you chose ruthless operational focus.",
  },
};
const refusedDecision = {
  decisionAccepted: false,
  nudge: "The board waits for a real decision.",
  outcome: "",
  metrics: { reputation: 0, cash: 0, morale: 0 },
  nextScenario: null,
};

const budget = () => ({ attemptTimeoutMs: 5_000, totalMs: 10_000 });
const llm = { budget };

describe.skipIf(!url)("game service (real Postgres, fake LLM)", () => {
  const pool = new Pool({ connectionString: url, max: 5 });
  const db = drizzle({ client: pool });
  const repo = createSessionRepository(db);
  let owner: string;

  beforeEach(() => {
    owner = `test-${randomUUID()}`;
  });
  afterAll(async () => {
    await db.execute(sql`delete from sessions where owner_id like 'test-%'`);
    await pool.end();
  });

  async function started(
    story: Step[],
    deps: Partial<Parameters<typeof createGameService>[0]> = {},
  ) {
    const storyLink = fakeLink(story);
    const svc = createGameService({
      repo,
      factsChain: [fakeLink([facts])],
      storyChain: [storyLink],
      ...deps,
    });
    const s = await svc.create({
      ownerId: owner,
      leaderInput: "tim cook",
      llm,
    });
    return { svc, s, storyLink };
  }

  const code = (e: unknown) => (e as ApiError).code;

  it("plays a full game and hides the spoiler until the end", async () => {
    const { svc, s, storyLink } = await started([
      scenario,
      accepted,
      accepted,
      final,
    ]);
    expect(JSON.stringify(s)).not.toContain("SPOILER");
    const tpId = s.turningPoints[0]?.id ?? "";
    let v = await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: tpId,
      requestId: randomUUID(),
      llm,
    });
    for (const round of [1, 2, 3]) {
      expect(JSON.stringify(v)).not.toContain("SPOILER");
      v = await svc.decide({
        id: s.id,
        ownerId: owner,
        decision: `move ${round}`,
        requestId: randomUUID(),
        expectedRound: round,
        llm,
      });
    }
    expect(v.status).toBe("ended");
    expect(v.rounds).toHaveLength(3);
    expect(v.ending?.whatActuallyHappened).toContain("SPOILER 1998");
    expect(storyLink.calls()).toBe(4);
  });

  it("replays a decide with the same requestId without an LLM call", async () => {
    const { svc, s, storyLink } = await started([scenario, accepted]);
    await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const first = await svc.decide({
      id: s.id,
      ownerId: owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    const again = await svc.decide({
      id: s.id,
      ownerId: owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    expect(again.rounds).toEqual(first.rounds);
    expect(storyLink.calls()).toBe(2);
  });

  it("refuses a requestId reused for another step before calling the LLM (409, not 500)", async () => {
    const { svc, s, storyLink } = await started([scenario, accepted]);
    const req = randomUUID();
    await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: req,
      llm,
    });
    const error = await svc
      .decide({
        id: s.id,
        ownerId: owner,
        decision: "outsource",
        requestId: req,
        expectedRound: 1,
        llm,
      })
      .catch((e: unknown) => e);
    expect(code(error)).toBe("REQUEST_ID_REUSED");
    expect(storyLink.calls()).toBe(1);
  });

  it("remembers a rejected decision: its replay is the same 422 without an LLM call", async () => {
    const { svc, s, storyLink } = await started([scenario, refusedDecision]);
    await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const attempt = () =>
      svc
        .decide({
          id: s.id,
          ownerId: owner,
          decision: "asdf",
          requestId: req,
          expectedRound: 1,
          llm,
        })
        .catch((e: unknown) => e);
    expect(code(await attempt())).toBe("DECISION_REJECTED");
    expect(code(await attempt())).toBe("DECISION_REJECTED");
    expect(storyLink.calls()).toBe(2);
    expect((await svc.view(s.id, owner)).status).toBe("awaiting_decision");
  });

  it("releases the claim when the LLM fails, and the same requestId then succeeds", async () => {
    const { svc, s } = await started([
      scenario,
      new Error("provider down"),
      accepted,
    ]);
    await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const error = await svc
      .decide({
        id: s.id,
        ownerId: owner,
        decision: "outsource",
        requestId: req,
        expectedRound: 1,
        llm,
      })
      .catch((e: unknown) => e);
    expect((error as Error).name).toBe("LlmUnavailableError");
    expect((await svc.view(s.id, owner)).status).toBe("awaiting_decision");
    const ok = await svc.decide({
      id: s.id,
      ownerId: owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    expect(ok.currentRound).toBe(2);
  });

  it("choose: a failing save releases the claim (no session stuck in generating)", async () => {
    const failingRepo = {
      ...repo,
      saveFirstRound: vi.fn().mockRejectedValue(new Error("deadlock")),
    };
    const { svc, s } = await started([scenario], { repo: failingRepo });
    await svc
      .choose({
        id: s.id,
        ownerId: owner,
        turningPointId: "tp1",
        requestId: randomUUID(),
        llm,
      })
      .catch(() => undefined);
    const [row] = await db.select().from(sessions).where(eq(sessions.id, s.id));
    expect(row?.status).toBe("choosing");
    expect(row?.pendingRequestId).toBeNull();
  });

  it("same requestId twice at once: one result, one IN_PROGRESS, one LLM call", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow = fakeLink([scenario], () => gate);
    const svc = createGameService({
      repo,
      factsChain: [fakeLink([facts])],
      storyChain: [slow],
    });
    const s = await svc.create({
      ownerId: owner,
      leaderInput: "tim cook",
      llm,
    });
    const req = randomUUID();
    const a = svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: req,
      llm,
    });
    await new Promise((r) => setTimeout(r, 50));
    const b = await svc
      .choose({
        id: s.id,
        ownerId: owner,
        turningPointId: "tp1",
        requestId: req,
        llm,
      })
      .catch((e: unknown) => e);
    release();
    expect(code(b)).toBe("IN_PROGRESS");
    expect((await a).currentRound).toBe(1);
    expect(slow.calls()).toBe(1);
  });

  it("an expired lock shows the actionable status and can be claimed again", async () => {
    const { svc, s } = await started([scenario]);
    await db
      .update(sessions)
      .set({
        status: "generating",
        pendingRequestId: randomUUID(),
        lockedUntil: new Date(Date.now() - 1_000),
      })
      .where(eq(sessions.id, s.id));
    expect((await svc.view(s.id, owner)).status).toBe("choosing");
    const v = await svc.choose({
      id: s.id,
      ownerId: owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    expect(v.currentRound).toBe(1);
  });

  it("create with the same requestId replays the session without a second facts call", async () => {
    const factsLink = fakeLink([facts]);
    const svc = createGameService({
      repo,
      factsChain: [factsLink],
      storyChain: [fakeLink([scenario])],
    });
    const requestId = randomUUID();
    const first = await svc.create({
      ownerId: owner,
      leaderInput: "tim cook",
      requestId,
      llm,
    });
    const again = await svc.create({
      ownerId: owner,
      leaderInput: "tim cook",
      requestId,
      llm,
    });
    expect(again.id).toBe(requestId);
    expect(again.id).toBe(first.id);
    expect(factsLink.calls()).toBe(1);
  });

  it("another owner gets 404 everywhere", async () => {
    const { svc, s } = await started([scenario]);
    const stranger = `test-${randomUUID()}`;
    expect(code(await svc.view(s.id, stranger).catch((e: unknown) => e))).toBe(
      "NOT_FOUND",
    );
    const e = await svc
      .choose({
        id: s.id,
        ownerId: stranger,
        turningPointId: "tp1",
        requestId: randomUUID(),
        llm,
      })
      .catch((x: unknown) => x);
    expect(code(e)).toBe("NOT_FOUND");
  });
});
