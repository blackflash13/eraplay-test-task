import { z } from "zod";
import { MAX_DECISION_LENGTH } from "@/core/prompts/story";
import { getGameService } from "@/server/game";
import {
  ApiError,
  json,
  parseSessionId,
  readJson,
  toErrorResponse,
} from "@/server/http/api";
import { readOwner } from "@/server/http/owner";
import { requestBudget } from "@/server/llm-providers/budget";

export const maxDuration = 60;

const decideBody = z.object({
  decision: z.string().trim().min(3).max(MAX_DECISION_LENGTH),
  requestId: z.uuid(),
  expectedRound: z.number().int().min(1).max(10),
});

/**
 * Submit the decision for `expectedRound` → consequence + next scenario, or the ending.
 * Replaying the same requestId returns the stored result without a new LLM call.
 */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/decide">,
) {
  const started = Date.now();
  try {
    const id = parseSessionId((await ctx.params).id);
    const body = await readJson(request, decideBody);
    const ownerId = await readOwner();
    if (!ownerId) throw new ApiError(404, "NOT_FOUND", "Session not found.");
    const session = await getGameService().decide({
      id,
      ownerId,
      ...body,
      // No abortSignal: the generation outlives a disconnected client, so its retry
      // (same requestId) gets IN_PROGRESS → the stored result, not a second LLM call.
      llm: { budget: () => requestBudget(started) },
    });
    return json({ session });
  } catch (error) {
    return toErrorResponse(error);
  }
}
