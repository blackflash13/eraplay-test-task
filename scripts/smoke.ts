/**
 * Full game flow against a running server (real LLM calls: ~5 per run).
 *   pnpm smoke                                   → http://localhost:3000
 *   pnpm smoke https://eraplay-test-task.vercel.app
 * Checks: create → choose → 3 decisions → ended; replaying a decide with the same requestId
 * returns the stored result; another owner's cookie gets 404.
 */
import { randomUUID } from "node:crypto";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const leader = process.argv[3] ?? "Tim Cook";
let cookie = "";
let failed = false;

const check = (label: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "✓" : "✗"} ${label}${extra ? ` – ${extra}` : ""}`);
  if (!ok) failed = true;
};

async function call(
  method: string,
  path: string,
  body?: unknown,
  asCookie = cookie,
) {
  const t0 = performance.now();
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(asCookie ? { cookie: asCookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie && asCookie === cookie) cookie = setCookie.split(";")[0] ?? "";
  // biome-ignore lint/suspicious/noExplicitAny: smoke script reads loose JSON responses
  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, json, ms: Math.round(performance.now() - t0) };
}

try {
  await fetch(`${base}/api/health`);
} catch {
  console.error(
    `No server at ${base}. Start it first in another terminal, e.g.\n  DATABASE_URL=postgres://app:app@127.0.0.1:5434/turning_points pnpm dev --port 3007`,
  );
  process.exit(1);
}

const created = await call("POST", "/api/sessions", { leaderName: leader });
check(
  "create session",
  created.status === 201,
  `${created.status} in ${created.ms} ms`,
);
if (created.status !== 201) {
  console.log(JSON.stringify(created.json));
  process.exit(1);
}
const session = created.json.session;
check(
  "no spoiler before the end",
  !JSON.stringify(session).includes("whatActuallyHappened"),
);
check("anon cookie issued", cookie.startsWith("anon_id="));

const chosen = await call("POST", `/api/sessions/${session.id}/choose`, {
  turningPointId: session.turningPoints[0].id,
  requestId: randomUUID(),
});
check(
  "choose → round 1",
  chosen.status === 200 && chosen.json.session?.currentRound === 1,
  `${chosen.status} in ${chosen.ms} ms`,
);

const decisions = [
  "I take the job and immediately audit every factory and supplier contract.",
  // An unexpected but legitimate strategic move: must be accepted (it was rejected
  // by the first prompt version – see VERIFICATION.md).
  "I close our own factories and move to contract manufacturing in Asia.",
  "I invest the savings into a just-in-time inventory system and tell investors.",
];

// Gibberish is refused (422 + nudge) and does not spend the round.
const junk = await call("POST", `/api/sessions/${session.id}/decide`, {
  decision: "asdf qwer zxcv lol",
  requestId: randomUUID(),
  expectedRound: 1,
});
const afterJunk = await call("GET", `/api/sessions/${session.id}`);
check(
  "gibberish → 422 DECISION_REJECTED, round not spent",
  junk.status === 422 &&
    junk.json.error?.code === "DECISION_REJECTED" &&
    afterJunk.json.session?.currentRound === 1 &&
    afterJunk.json.session?.status === "awaiting_decision",
  `${junk.status} in ${junk.ms} ms`,
);
let lastRequestId = "";
let current = chosen.json.session;
for (const [i, decision] of decisions.entries()) {
  lastRequestId = randomUUID();
  const res = await call("POST", `/api/sessions/${session.id}/decide`, {
    decision,
    requestId: lastRequestId,
    expectedRound: i + 1,
  });
  check(
    `decide round ${i + 1}`,
    res.status === 200,
    `${res.status} in ${res.ms} ms${res.status !== 200 ? ` ${JSON.stringify(res.json.error)}` : ""}`,
  );
  if (res.status !== 200) process.exit(1);
  current = res.json.session;
}
check(
  "status ended with an ending",
  current.status === "ended" && Boolean(current.ending?.epilogue),
);
check(
  "ending reveals what really happened",
  Boolean(current.ending?.whatActuallyHappened),
);

const replay = await call("POST", `/api/sessions/${session.id}/decide`, {
  decision: decisions[2],
  requestId: lastRequestId,
  expectedRound: 3,
});
check(
  "replay of the last decide → 200, fast (no LLM)",
  replay.status === 200 && replay.ms < 3_000,
  `${replay.status} in ${replay.ms} ms`,
);
check(
  "replay created no extra round",
  replay.json.session?.rounds?.length === 3,
);

const resumed = await call("GET", `/api/sessions/${session.id}`);
check(
  "resume via GET",
  resumed.status === 200 && resumed.json.session?.status === "ended",
);

const stranger = await call(
  "GET",
  `/api/sessions/${session.id}`,
  undefined,
  `anon_id=${randomUUID()}`,
);
check("another owner → 404", stranger.status === 404);

const list = await call("GET", "/api/sessions");
check(
  "my sessions list contains it",
  list.json.sessions?.some((s: { id: string }) => s.id === session.id),
);

process.exit(failed ? 1 : 0);
