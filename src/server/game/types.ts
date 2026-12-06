import type { Budget, LlmLink } from "@/core/llm/generate-structured";
import type { LeaderCache } from "@/server/repositories/leader-cache";
import type { SessionRepository } from "@/server/repositories/sessions";

export type GameDeps = {
  repo: SessionRepository;
  factsChain: LlmLink[];
  storyChain: LlmLink[];
  warmDb?: () => Promise<unknown>;
  leaderCache?: LeaderCache;
  spendLlmCall?: () => Promise<void>;
};

export type LlmCallOptions = {
  budget: () => Budget;
  abortSignal?: AbortSignal;
};
