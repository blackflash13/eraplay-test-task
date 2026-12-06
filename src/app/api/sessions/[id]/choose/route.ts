import { z } from "zod";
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

const chooseBody = z.object({
  turningPointId: z.string().min(1).max(40),
  requestId: z.uuid(),
});

/** Pick a turning point → round 1 scenario. Replaying the same requestId returns the stored result. */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/choose">,
) {
  const started = Date.now();
  try {
    const id = parseSessionId((await ctx.params).id);
    const body = await readJson(request, chooseBody);
    const ownerId = await readOwner();
    if (!ownerId) throw new ApiError(404, "NOT_FOUND", "Session not found.");
    const session = await getGameService().choose({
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
