import { connection } from "next/server";
import { z } from "zod";
import {
  MAX_LEADER_INPUT_LENGTH,
  MIN_LEADER_INPUT_LENGTH,
} from "@/core/limits";
import { getGameService } from "@/server/game";
import { json, readJson, toErrorResponse } from "@/server/http/api";
import { ensureOwner, readOwner } from "@/server/http/owner";
import { requestBudget } from "@/server/llm-providers/budget";

export const maxDuration = 60;

const createBody = z.object({
  leaderName: z
    .string()
    .trim()
    .min(MIN_LEADER_INPUT_LENGTH)
    .max(MAX_LEADER_INPUT_LENGTH),
  requestId: z.uuid().optional(),
});

export async function POST(request: Request) {
  const started = Date.now();
  try {
    const { leaderName, requestId } = await readJson(request, createBody);
    const ownerId = await ensureOwner();
    const session = await getGameService().create({
      ownerId,
      leaderInput: leaderName,
      requestId,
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
