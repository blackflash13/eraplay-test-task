import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createGameService } from "@/server/game/service";
import {
  accepted,
  code,
  facts,
  fakeLink,
  final,
  gameHarness,
  llm,
  refusedDecision,
  scenario,
  url,
} from "./support/game-harness";

describe.skipIf(!url)("game flow (real Postgres, fake LLM)", () => {
  const h = gameHarness();
  it("plays a full game and hides the spoiler until the end", async () => {
    const { svc, s, storyLink } = await h.started([
      scenario,
      accepted,
      accepted,
      final,
    ]);
    expect(JSON.stringify(s)).not.toContain("SPOILER");
    const tpId = s.turningPoints[0]?.id ?? "";
    let v = await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: tpId,
      requestId: randomUUID(),
      llm,
    });
    for (const round of [1, 2, 3]) {
      expect(JSON.stringify(v)).not.toContain("SPOILER");
      v = await svc.decide({
        id: s.id,
        ownerId: h.owner,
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
    const { svc, s, storyLink } = await h.started([scenario, accepted]);
    await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const first = await svc.decide({
      id: s.id,
      ownerId: h.owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    const again = await svc.decide({
      id: s.id,
      ownerId: h.owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    expect(again.rounds).toEqual(first.rounds);
    expect(storyLink.calls()).toBe(2);
  });

  it("refuses a requestId reused for another step before calling the LLM (409, not 500)", async () => {
    const { svc, s, storyLink } = await h.started([scenario, accepted]);
    const req = randomUUID();
    await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: req,
      llm,
    });
    const error = await svc
      .decide({
        id: s.id,
        ownerId: h.owner,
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
    const { svc, s, storyLink } = await h.started([scenario, refusedDecision]);
    await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const attempt = () =>
      svc
        .decide({
          id: s.id,
          ownerId: h.owner,
          decision: "asdf",
          requestId: req,
          expectedRound: 1,
          llm,
        })
        .catch((e: unknown) => e);
    expect(code(await attempt())).toBe("DECISION_REJECTED");
    expect(code(await attempt())).toBe("DECISION_REJECTED");
    expect(storyLink.calls()).toBe(2);
    expect((await svc.view(s.id, h.owner)).status).toBe("awaiting_decision");
  });

  it("releases the claim when the LLM fails, and the same requestId then succeeds", async () => {
    const { svc, s } = await h.started([
      scenario,
      new Error("provider down"),
      accepted,
    ]);
    await svc.choose({
      id: s.id,
      ownerId: h.owner,
      turningPointId: "tp1",
      requestId: randomUUID(),
      llm,
    });
    const req = randomUUID();
    const error = await svc
      .decide({
        id: s.id,
        ownerId: h.owner,
        decision: "outsource",
        requestId: req,
        expectedRound: 1,
        llm,
      })
      .catch((e: unknown) => e);
    expect((error as Error).name).toBe("LlmUnavailableError");
    expect((await svc.view(s.id, h.owner)).status).toBe("awaiting_decision");
    const ok = await svc.decide({
      id: s.id,
      ownerId: h.owner,
      decision: "outsource",
      requestId: req,
      expectedRound: 1,
      llm,
    });
    expect(ok.currentRound).toBe(2);
  });

  it("create with the same requestId replays the session without a second facts call", async () => {
    const factsLink = fakeLink([facts]);
    const svc = createGameService({
      repo: h.repo,
      factsChain: [factsLink],
      storyChain: [fakeLink([scenario])],
    });
    const requestId = randomUUID();
    const first = await svc.create({
      ownerId: h.owner,
      leaderInput: "tim cook",
      requestId,
      llm,
    });
    const again = await svc.create({
      ownerId: h.owner,
      leaderInput: "tim cook",
      requestId,
      llm,
    });
    expect(again.id).toBe(requestId);
    expect(again.id).toBe(first.id);
    expect(factsLink.calls()).toBe(1);
  });
});
