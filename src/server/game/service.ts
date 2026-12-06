import { withDbRetry } from "@/server/db/retry";
import { createClaims } from "./claims";
import { createSessionCreator } from "./create-session";
import { createStorySteps } from "./story-steps";
import type { GameDeps } from "./types";

export type { GameDeps, LlmCallOptions } from "./types";

export function createGameService(deps: GameDeps) {
  const claims = createClaims(deps.repo);
  const steps = createStorySteps(deps, claims);
  return {
    view: claims.view,
    list: (ownerId: string) =>
      withDbRetry("session_list", () => deps.repo.listByOwner(ownerId)),
    create: createSessionCreator(deps),
    choose: steps.choose,
    decide: steps.decide,
  };
}

export type GameService = ReturnType<typeof createGameService>;
