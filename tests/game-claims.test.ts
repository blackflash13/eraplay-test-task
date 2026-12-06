import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { sessions } from "@/server/db/schema";
import { createGameService } from "@/server/game/service";
import {
  code,
  facts,
  fakeLink,
  gameHarness,
  llm,
  scenario,
  url,
} from "./support/game-harness";

describe.skipIf(!url)("game claims (real Postgres, fake LLM)", () => {
  const h = gameHarness();
  it("choose: a failing save releases the claim (no session stuck in generating)", async () => {
    const failingRepo = {
      ...h.repo,
      saveFirstRound: vi.fn().mockRejectedValue(new Error("deadlock")),
    };
    const { svc, s } = await h.started([scenario], { repo: failingRepo });
    await svc
      .choose({
        id: s.id,
        ownerId: h.owner,
        turningPointId: "tp1",
        requestId: randomUUID(),
        llm,
      })
      .catch(() => undefined);
    const [row] = await h.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, s.id));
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
      repo: h.repo,
      factsChain: [fakeLink([facts])],
      storyChain: [slow],
    });
    const s = await svc.create({
      ownerId: h.owner,
      leaderInput: "tim cook",
      llm,
    });
    const req = randomUUID();
    const a = svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: req,
      llm,
    });
    await new Promise((r) => setTimeout(r, 50));
    const b = await svc
      .choose({
        id: s.id,
        ownerId: h.owner,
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
    const { svc, s } = await h.started([scenario]);
    await h.db
      .update(sessions)
      .set({
        status: "generating",
        pendingRequestId: randomUUID(),
        lockedUntil: new Date(Date.now() - 1_000),
      })
      .where(eq(sessions.id, s.id));
    expect((await svc.view(s.id, h.owner)).status).toBe("choosing");
    const v = await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    expect(v.currentRound).toBe(1);
  });

  it("another h.owner gets 404 everywhere", async () => {
    const { svc, s } = await h.started([scenario]);
    const stranger = `${h.prefix}${randomUUID()}`;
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
