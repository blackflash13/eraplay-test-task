import { z } from "zod";
import { getEnv } from "@/env";
import { getGameService } from "@/server/game";
import {
  ApiError,
  json,
  parseSessionId,
  readJson,
  toErrorResponse,
} from "@/server/http/api";
import { clientKey } from "@/server/http/client-key";
import { readOwner } from "@/server/http/owner";
import { requestBudget } from "@/server/llm-providers/budget";

export const maxDuration = 60;

const chooseBody = z.object({
  turningPointId: z.string().min(1).max(40),
  requestId: z.uuid(),
});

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
      llm: {
        budget: () => requestBudget(started),
        clientKey: clientKey(request, getEnv().IP_HASH_SECRET),
      },
    });
    return json({ session });
  } catch (error) {
    return toErrorResponse(error);
  }
}
