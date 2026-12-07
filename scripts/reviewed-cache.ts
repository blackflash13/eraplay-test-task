import { readFileSync, writeFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { generateStructured } from "@/core/llm/generate-structured";
import {
  normalizeLeaderName,
  TURNING_POINTS_PROMPT_VERSION,
  TURNING_POINTS_SYSTEM,
  turningPointsPrompt,
} from "@/core/prompts/turning-points";
import {
  selectTurningPoints,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import { parseEnv } from "@/env";
import { buildLlmChain } from "@/server/llm-providers/chain";
import { createLeaderCache } from "@/server/repositories/leader-cache";

type Entry = { payload: unknown; model: string };
const [mode, file, ...rest] = process.argv.slice(2);

async function generate(out: string, names: string[]) {
  const link = buildLlmChain(parseEnv(process.env), "facts")[0];
  if (!link) throw new Error("LLM_CHAIN_FACTS is empty");
  const results: Record<string, Entry> = {};
  for (const name of names) {
    try {
      const result = await generateStructured(
        [{ ...link, attemptTimeoutMs: 40_000 }],
        {
          step: "reviewed_cache",
          schema: turningPointsResultSchema,
          system: TURNING_POINTS_SYSTEM,
          prompt: turningPointsPrompt(name),
          temperature: 0,
          maxOutputTokens: 2_500,
        },
      );
      const selection = selectTurningPoints(result.data);
      if (selection.kind !== "ok") {
        console.log(`${name}: ${selection.kind}`);
        continue;
      }
      results[normalizeLeaderName(name)] = {
        payload: result.data,
        model: result.link,
      };
      console.log(`${name} [${result.link}]`);
      for (const p of selection.points) {
        console.log(`   ${p.year} ${p.title}\n      ${p.whatActuallyHappened}`);
      }
    } catch (error) {
      console.log(`${name}: ${(error as Error).message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(
    `\nSaved ${Object.keys(results).length} entries to ${out} for review.`,
  );
}

async function write(input: string, skip: Set<string>) {
  const url = process.env.TARGET_DATABASE_URL;
  if (!url)
    throw new Error("TARGET_DATABASE_URL is not set (put it in .env.target)");
  const data = JSON.parse(readFileSync(input, "utf8")) as Record<string, Entry>;
  const pool = new Pool({ connectionString: url, max: 1 });
  const cache = createLeaderCache(
    drizzle({ client: pool }),
    TURNING_POINTS_PROMPT_VERSION,
  );
  const written: string[] = [];
  for (const [key, { payload, model }] of Object.entries(data)) {
    if (skip.has(key)) continue;
    const parsed = turningPointsResultSchema.parse(payload);
    const selection = selectTurningPoints(parsed);
    if (selection.kind !== "ok" || selection.points.length !== 3) {
      throw new Error(
        `${key}: does not yield 3 turning points, nothing written`,
      );
    }
    await cache.put(key, parsed, model);
    written.push(key);
  }
  await pool.end();
  console.log(`Wrote ${written.length}: ${written.join(", ")}`);
}

if (mode === "generate" && file) {
  await generate(file, rest);
} else if (mode === "write" && file) {
  await write(file, new Set(rest.map(normalizeLeaderName)));
} else {
  console.log(
    "Usage:\n  pnpm reviewed-cache generate <out.json> <name>...\n  pnpm reviewed-cache write <in.json> [skip name]...   (TARGET_DATABASE_URL in the git-ignored .env.target)",
  );
  process.exitCode = 1;
}
