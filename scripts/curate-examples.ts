import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  normalizeLeaderName,
  TURNING_POINTS_PROMPT_VERSION,
} from "@/core/prompts/turning-points";
import {
  selectTurningPoints,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import { createLeaderCache } from "@/server/repositories/leader-cache";
import { curatedExamples } from "./data/curated-examples";

const write = process.argv.includes("--write");

for (const [name, payload] of Object.entries(curatedExamples)) {
  const parsed = turningPointsResultSchema.parse(payload);
  const selection = selectTurningPoints(parsed);
  if (selection.kind !== "ok" || selection.points.length !== 3) {
    throw new Error(`${name}: curated payload does not yield 3 points`);
  }
  console.log(`${name} → key "${normalizeLeaderName(name)}"`);
  for (const p of selection.points) console.log(`   ${p.year}  ${p.title}`);
}

if (!write) {
  console.log("\nValidated. Re-run with --write to upsert into leader_cache.");
} else {
  const url = process.env.TARGET_DATABASE_URL;
  if (!url)
    throw new Error("TARGET_DATABASE_URL is not set (put it in .env.target)");
  const pool = new Pool({ connectionString: url, max: 1 });
  const cache = createLeaderCache(
    drizzle({ client: pool }),
    TURNING_POINTS_PROMPT_VERSION,
  );
  for (const [name, payload] of Object.entries(curatedExamples)) {
    await cache.put(normalizeLeaderName(name), payload, "curated");
  }
  await pool.end();
  console.log(
    `\nWrote ${Object.keys(curatedExamples).length} curated rows (${TURNING_POINTS_PROMPT_VERSION}).`,
  );
}
