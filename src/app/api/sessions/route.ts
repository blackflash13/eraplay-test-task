import { connection } from "next/server";
import { z } from "zod";
import { getGameService } from "@/server/game";
import { json, readJson, toErrorResponse } from "@/server/http/api";
import { ensureOwner, readOwner } from "@/server/http/owner";
import { requestBudget } from "@/server/llm-providers/budget";

export const maxDuration = 60;

const createBody = z.object({ leaderName: z.string().trim().min(2).max(80) });

/** Start a game: find the leader's turning points (LLM), create the session. */
export async function POST(request: Request) {
  const started = Date.now();
  try {
    const { leaderName } = await readJson(request, createBody);
    const ownerId = await ensureOwner();
    const session = await getGameService().create({
      ownerId,
      leaderInput: leaderName,
      llm: {
        budget: () => requestBudget(started),
        abortSignal: request.signal,
      },
    });
    return json({ session }, 201);
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** "My sessions" for the anonymous owner (empty without a cookie). */
export async function GET() {
  await connection();
  try {
    const ownerId = await readOwner();
    const sessions = ownerId ? await getGameService().list(ownerId) : [];
    return json({ sessions });
  } catch (error) {
    return toErrorResponse(error);
  }
}
