import { randomUUID } from "node:crypto";
import { MockLanguageModelV4 } from "ai/test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach } from "vitest";
import type { LlmLink } from "@/core/llm/generate-structured";
import { createGameService, type GameDeps } from "@/server/game/service";
import type { ApiError } from "@/server/http/api";
import { createSessionRepository } from "@/server/repositories/sessions";

export const url = process.env.TEST_DATABASE_URL;

export const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

export type Step = unknown | Error;

export function fakeLink(
  queue: Step[],
  before?: () => Promise<void>,
  id = "fake",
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
    id,
    model: new MockLanguageModelV4({ doGenerate }),
    calls: () => calls,
  };
}

export const tp = (year: number, title: string) => ({
  id: `m${year}`,
  year,
  title,
  context: "Apple is weeks from bankruptcy and needs operational discipline.",
  stakes: "A safe career at Compaq versus a sinking ship.",
  whatActuallyHappened: `SPOILER ${year}: he did it and it worked.`,
  confidence: "high",
});
export const facts = {
  status: "ok",
  canonicalName: "Tim Cook",
  candidates: null,
  points: [
    tp(1998, "Joining Apple"),
    tp(2011, "Becoming CEO"),
    tp(2016, "FBI case"),
  ],
};
export const scenario = {
  title: "Day one at Apple",
  setting: "Cupertino, 1998",
  narrative:
    "You walk into a company with months of unsold inventory, unhappy suppliers and a CEO who wants miracles by spring.",
  stakeholders: ["Steve Jobs"],
  pressure: "Cash runs out in 90 days.",
  suggestedOptions: ["Outsource", "Liquidate", "Wait"],
};
export const outcome =
  "Your move lands hard: suppliers renegotiate, the warehouses empty and the board finally breathes again.";
export const metrics = { reputation: 1, cash: 1, morale: -1 };
export const accepted = {
  decisionAccepted: true,
  nudge: null,
  outcome,
  metrics,
  nextScenario: scenario,
};
export const final = {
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
export const refusedDecision = {
  decisionAccepted: false,
  nudge: "The board waits for a real decision.",
  outcome: "",
  metrics: { reputation: 0, cash: 0, morale: 0 },
  nextScenario: null,
};

export const budget = () => ({ attemptTimeoutMs: 5_000, totalMs: 10_000 });
export const llm = { budget };

export const code = (e: unknown) => (e as ApiError).code;

export function gameHarness() {
  const pool = new Pool({ connectionString: url, max: 5 });
  const db = drizzle({ client: pool });
  const repo = createSessionRepository(db);
  const prefix = `test-${randomUUID().slice(0, 8)}-`;
  const h = {
    prefix,
    db,
    repo,
    owner: "",
    async started(story: Step[], deps: Partial<GameDeps> = {}) {
      const storyLink = fakeLink(story);
      const svc = createGameService({
        repo,
        factsChain: [fakeLink([facts])],
        storyChain: [storyLink],
        ...deps,
      });
      const s = await svc.create({
        ownerId: h.owner,
        leaderInput: "tim cook",
        llm,
      });
      return { svc, s, storyLink };
    },
  };
  beforeEach(() => {
    h.owner = `${prefix}${randomUUID()}`;
  });
  afterAll(async () => {
    await db.execute(
      sql`delete from sessions where owner_id like ${`${prefix}%`}`,
    );
    await db.execute(
      sql`delete from leader_cache where normalized_name like 'test leader %'`,
    );
    await db.execute(sql`delete from rate_limits where key like 'test-%'`);
    await pool.end();
  });
  return h;
}
