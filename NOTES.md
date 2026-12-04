# NOTES – AI process log

Raw log for the README "How AI was used" section. Times are relative to the 4-hour timer.

## Before the timer (not counted)

- Planning with Claude Code from the plan pack: an architect draft and a performance/reliability review merged into one plan (decisions, data model, API, LLM design, 30 failure modes, 6 iterations, cut list).
- Pre-start doc verification by parallel web-fetch agents, each quoting its official source:
  - Gemini (models, per-project rate limits, `thinkingLevel`, structured output);
  - Groq (`gpt-oss-20b` strict `json_schema`, Llama 3.x deprecated);
  - Vercel Hobby (Fluid Compute, 300 s duration, Node 26 default, pnpm 12 only via Corepack);
  - Neon (scale-to-zero 5 min fixed on Free, PgBouncer transaction mode, migrations via direct URL);
  - Next.js 16.5 (`proxy`, `next lint` removed);
  - AI SDK 7 (`generateText` + `Output.object`, no built-in cross-provider fallback);
  - TypeScript 7 (no JS API, so typescript-eslint is incompatible → Biome);
  - Drizzle v1 rc; Postgres 19.
- Plan corrections made before coding:
  - LLM call outside the DB transaction;
  - `decision_request_id` for idempotent decide;
  - 409 `IN_PROGRESS` while a request is still generating;
  - `maxTokens` raised to ~2000 for consequence + next scenario;
  - `pg` + `attachDatabasePool` instead of postgres.js;
  - English only in v1.
- Human decision: the latest stack as of December 2026 (Node 26 LTS, pnpm 12, TS 7, AI SDK 7, Drizzle v1, Postgres 19).
- Agent mistake caught by the human: the agent globally installed pnpm without per-command approval. A rule against it now lives in the agent's global instructions and memory.

## Iteration 1 – skeleton (start 19:32 EET = 0:00)

- `create-next-app` 16.5 with Biome, Tailwind 4, App Router, `src/`. Used `--disable-git` because create-next-app would otherwise commit on its own.
- Upgraded the scaffold's pinned tooling to the latest versions: TS 5.9 → 7.0.2, Biome 2.4 → 2.6.10, `@types/node` 20 → 26. Added Vitest 5.1 and Zod 4.6.
- TS 7 changes defaults (`types: []`), so added `"types": ["node"]` to tsconfig.
- pnpm kept the build scripts of `sharp` and `unrs-resolver` disabled (`allowBuilds: false`). Left as is; not needed.
- Found in the bundled Next docs (`node_modules/next/dist/docs`): with Cache Components, a GET route handler that doesn't read request data gets prerendered at build time. `/api/health` therefore calls `await connection()` and sends `Cache-Control: no-store`. A unit test covers it.
- Local Postgres 19 runs in docker compose on `127.0.0.1:5434`: port 5432 is taken by another local project's container, which was left untouched.
- Checks: `pnpm lint`, `pnpm typecheck` (tsc 7.0.2), `pnpm test` (3 tests) and `pnpm build` are all green. `next build` re-adds `allowJs` / `esModuleInterop` to tsconfig itself.
- Delivered at ~0:05; the 0:20 checkpoint is met except for the empty Vercel deploy, which waits for the first push.

## Architect review (during the timer, ~0:10)

- An independent architect agent reviewed the plan: the architecture is sound, but it found 3 design holes and estimated the schedule at 285–310 min instead of 240 (an experience-based estimate, not a measurement).
- Accepted:
  - Session lock fix (blocker): claim by `current_round` + expected status or expired `locked_until`; `pending_request_id`; no `version` and no `failed` status; a retry resends the same decision text.
  - LLM budget: two-link chain (`gemini-3.8-flash` → Groq `gpt-oss-20b`); on timeout, 429 or 5xx go straight to the next link; ~40 s total.
  - Accept `medium` turning points when fewer than 2 are `high`.
  - Cookie `Max-Age` 400 days.
  - Turning-point cache without TTL, keyed by `prompt_version`; warm the 4 chips.
  - Two LLM schemas chosen by the server by round number; Zod text limits ~2× the prompt targets.
  - Dropped: own provider port, `story_summary`, the `llm_calls` table, Server-Timing, the `language` column.
  - Softer IP limit for office NAT.
  - Prompt-quality pass added to the never-cut list.
- Rejected:
  - A deploy before the timer (the timer was already running);
  - Issuing the cookie via `proxy.ts` (the handler sets it; the disabled button prevents the race).
- The plan doc was updated (PLAN.md §14).
- CI caught what the local runs hid: `LayoutProps` is a global type that Next generates into `.next/types`. Locally it existed because of an earlier build, so `tsc` passed. Fix: `typecheck` = `next typegen && tsc --noEmit` (per the Next CLI docs). Verified on a clean checkout (`rm -rf .next`).
