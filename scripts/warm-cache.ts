import { randomUUID } from "node:crypto";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const names = process.argv.slice(3).length
  ? process.argv.slice(3)
  : ["Tim Cook", "Satya Nadella", "Indra Nooyi", "Jensen Huang"];

type Point = { id: string; year: number; title: string };
type Created = { session?: { leaderName: string; turningPoints: Point[] } };

async function create(name: string) {
  const started = performance.now();
  const response = await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ leaderName: name, requestId: randomUUID() }),
  });
  const body = (await response.json()) as Created & {
    error?: { code: string };
  };
  return {
    status: response.status,
    ms: Math.round(performance.now() - started),
    body,
  };
}

for (const name of names) {
  const first = await create(name);
  if (!first.body.session) {
    console.log(`✗ ${name}: ${first.status} ${first.body.error?.code ?? ""}`);
    continue;
  }
  const second = await create(name);
  console.log(
    `${name} → ${first.body.session.leaderName}: first ${first.ms} ms, again ${second.ms} ms`,
  );
  for (const point of first.body.session.turningPoints) {
    console.log(`   ${point.year}  ${point.title}`);
  }
}
