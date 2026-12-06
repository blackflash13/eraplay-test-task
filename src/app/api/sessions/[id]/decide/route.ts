import { z } from "zod";
import { MAX_DECISION_LENGTH, MIN_DECISION_LENGTH } from "@/core/limits";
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
  decision: z.string().trim().min(MIN_DECISION_LENGTH).max(MAX_DECISION_LENGTH),
  requestId: z.uuid(),
  expectedRound: z.number().int().min(1).max(10),
});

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
      llm: { budget: () => requestBudget(started) },
    });
    return json({ session });
  } catch (error) {
    return toErrorResponse(error);
  }
}
