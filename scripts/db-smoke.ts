/**
 * Round-trip check of the session repository against a real database
 * (local docker or Neon). Creates rows under a random owner and deletes them.
 *   pnpm db:smoke
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Scenario } from "@/core/schemas/story";
import { getDb } from "@/server/db/client";
import { rounds, sessions } from "@/server/db/schema";
import { createSessionRepository } from "@/server/repositories/sessions";

const fixtureScenario: Scenario = {
  title: "Smoke",
  setting: "Test",
  narrative: "x".repeat(100),
  stakeholders: ["Board"],
  pressure: "None",
  suggestedOptions: ["A", "B", "C"],
};

const db = getDb();
const repo = createSessionRepository(db);
const owner = `smoke-${randomUUID()}`;
const check = (label: string, ok: boolean) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) process.exitCode = 1;
};

try {
  const session = await repo.create({
    id: randomUUID(),
    ownerId: owner,
    leaderInput: "tim cook",
    leaderName: "Tim Cook",
    turningPoints: [],
  });
  check(
    "create returns a uuid and status 'choosing'",
    /^[0-9a-f-]{36}$/.test(session.id) && session.status === "choosing",
  );

  await db.insert(rounds).values([
    {
      sessionId: session.id,
      idx: 1,
      scenario: fixtureScenario,
      requestId: randomUUID(),
    },
    {
      sessionId: session.id,
      idx: 0,
      scenario: fixtureScenario,
      requestId: randomUUID(),
    },
  ]);
  const full = await repo.getWithRounds(session.id, owner);
  check(
    "getWithRounds returns rounds ordered by idx",
    JSON.stringify(full?.rounds.map((r) => r.idx)) === "[0,1]",
  );
  check(
    "another owner gets null (→ 404)",
    (await repo.getWithRounds(session.id, "someone-else")) === null,
  );

  const empty = await repo.create({
    id: randomUUID(),
    ownerId: owner,
    leaderInput: "x",
    leaderName: "X",
    turningPoints: [],
  });
  check(
    "session without rounds → empty list",
    (await repo.getWithRounds(empty.id, owner))?.rounds.length === 0,
  );

  const list = await repo.listByOwner(owner);
  check(
    "listByOwner returns both sessions, newest first",
    list.length === 2 && list[0]?.id === empty.id,
  );

  const duplicate = await db
    .insert(rounds)
    .values({
      sessionId: session.id,
      idx: 1,
      scenario: fixtureScenario,
      requestId: randomUUID(),
    })
    .then(() => "inserted")
    .catch(() => "rejected");
  check(
    "unique (session_id, idx) rejects a duplicate round",
    duplicate === "rejected",
  );
} finally {
  await db.delete(sessions).where(eq(sessions.ownerId, owner));
  await db.$client.end();
}
