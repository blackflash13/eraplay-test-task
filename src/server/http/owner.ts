import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { getEnv } from "@/env";

/** Anonymous ownership: an unguessable id in an httpOnly cookie (PLAN §14.4). */
const COOKIE = "anon_id";
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60; // browsers cap cookie lifetime at 400 days

export async function readOwner(): Promise<string | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  return value && z.uuid().safeParse(value).success ? value : null;
}

/** Returns the owner id, issuing the cookie on first use. */
export async function ensureOwner(): Promise<string> {
  const existing = await readOwner();
  if (existing) return existing;
  const ownerId = randomUUID();
  (await cookies()).set(COOKIE, ownerId, {
    httpOnly: true,
    secure: getEnv().NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return ownerId;
}
