import { connection } from "next/server";
import { getGameService } from "@/server/game";
import {
  ApiError,
  json,
  parseSessionId,
  toErrorResponse,
} from "@/server/http/api";
import { readOwner } from "@/server/http/owner";

/** Load (resume) a session. Another owner's session is a 404, not a 403. */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/sessions/[id]">,
) {
  await connection();
  try {
    const id = parseSessionId((await ctx.params).id);
    const ownerId = await readOwner();
    if (!ownerId) throw new ApiError(404, "NOT_FOUND", "Session not found.");
    return json({ session: await getGameService().view(id, ownerId) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
