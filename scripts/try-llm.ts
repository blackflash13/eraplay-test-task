/**
 * Manual check against real providers (uses quota: 2 calls by default).
 *   pnpm try:llm "Tim Cook"            turning points + one heavy consequence call (latency)
 *   pnpm try:llm "Tim Cook" --no-heavy turning points only
 *   LLM_CHAIN_FACTS=groq:openai/gpt-oss-120b pnpm try:llm "Tim Cook"   force a chain
 */
import { generateStructured } from "@/core/llm/generate-structured";
import {
  consequenceWithNextScenarioPrompt,
  STORY_SYSTEM,
} from "@/core/prompts/story";
import {
  TURNING_POINTS_SYSTEM,
  turningPointsPrompt,
} from "@/core/prompts/turning-points";
import {
  consequenceWithNextScenarioSchema,
  type Scenario,
} from "@/core/schemas/story";
import {
  selectTurningPoints,
  turningPointsResultSchema,
} from "@/core/schemas/turning-points";
import { getEnv } from "@/env";
import { buildLlmChain } from "@/server/llm-providers/chain";

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith("--")) ?? "Tim Cook";
const heavy = !args.includes("--no-heavy");

const env = getEnv();
const factsChain = buildLlmChain(env, "facts");
const storyChain = buildLlmChain(env, "story");
if (factsChain.length === 0 || storyChain.length === 0) {
  console.error(
    "No LLM provider configured: set GOOGLE_GENERATIVE_AI_API_KEY and/or GROQ_API_KEY in .env.local",
  );
  process.exit(1);
}
console.log(`Facts chain: ${factsChain.map((l) => l.id).join(" → ")}`);
console.log(`Story chain: ${storyChain.map((l) => l.id).join(" → ")}\n`);

const tp = await generateStructured(factsChain, {
  step: "turning_points",
  schema: turningPointsResultSchema,
  system: TURNING_POINTS_SYSTEM,
  prompt: turningPointsPrompt(name),
  temperature: 0.2,
  maxOutputTokens: 2_500,
});
console.log(`Turning points via ${tp.link} in ${tp.latencyMs} ms`);
console.log(JSON.stringify(tp.data, null, 2));

const selection = selectTurningPoints(tp.data);
console.log(
  `\nSelection: ${selection.kind}${selection.kind === "refused" ? ` (${selection.reason})` : ""}`,
);
if (selection.kind !== "ok" || !heavy) process.exit(0);

const point = selection.points[0];
if (!point) process.exit(0);
// Fixture scenario: we only measure the heaviest call (consequence + next scenario).
const scenario: Scenario = {
  title: point.title,
  setting: `${point.year}`,
  narrative: `${point.context} ${point.stakes}`.padEnd(120, " "),
  stakeholders: ["The board", "Key customers"],
  pressure: point.stakes,
  suggestedOptions: ["Act boldly", "Wait for more data", "Seek a partner"],
};
const decision =
  "I double down on the core product, cut two side projects and announce it publicly within a week.";

const story = await generateStructured(storyChain, {
  step: "consequence_next",
  schema: consequenceWithNextScenarioSchema,
  system: STORY_SYSTEM,
  prompt: consequenceWithNextScenarioPrompt(
    {
      leaderName: selection.leaderName,
      turningPoint: point,
      transcript: [],
      currentScenario: scenario,
      round: 1,
      maxRounds: 3,
    },
    decision,
  ),
  temperature: 0.8,
  maxOutputTokens: 2_500,
});
console.log(
  `\nHeavy call (consequence + next scenario) via ${story.link} in ${story.latencyMs} ms`,
);
console.log(JSON.stringify(story.data, null, 2));
