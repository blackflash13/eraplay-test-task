# NOTES – AI process log

Evidence of checks and fixes: summary in [VERIFICATION.md](VERIFICATION.md), full log in [docs/verification-log.md](docs/verification-log.md).

Raw log for the README "How AI was used" section. Times are relative to the 4-hour timer.

## Time log

| Session   | Iteration timer | Outside the timer: reviews and their fixes | Evidence                                                                                                           |
| --------- | --------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 04.12     | 0:55            | 0:00                                       | timer log below; the re-review agent ran on its own                                                                |
| 06.12     | 1:14            | 0:40                                       | commits 19:07–19:45, before the timer resumed at 19:47                                                             |
| 07.12     | 0:10            | 1:21                                       | 15:10–17:01 minus 20 min away from the keyboard; the timer stopped at 15:40. Later commits only edit documentation |
| **Total** | **~2:20**       | **~2:00**                                  | about **4:20**                                                                                                     |

> Note (added 07.12): in the raw log below, "off the timer" and "not counted" mean time outside the iteration timer. That time is included in the total above. The planning before the timer was a written plan with agents, with no code.

## Before the timer (not counted)

- Planning with Claude Code: an architect draft and a performance/reliability review merged into one plan (decisions, data model, API, LLM design, 30 failure modes, 6 iterations, cut list).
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
- The plan was updated with these decisions.
- CI caught what the local runs hid: `LayoutProps` is a global type that Next generates into `.next/types`. Locally it existed because of an earlier build, so `tsc` passed. Fix: `typecheck` = `next typegen && tsc --noEmit` (per the Next CLI docs). Verified on a clean checkout (`rm -rf .next`).
- Prod deploy via Vercel Git integration (pnpm 12 through Corepack): https://eraplay-test-task.vercel.app. `/api/health` returns 200 with `no-store` and `x-vercel-cache: MISS`, a fresh timestamp on every call. Checkpoint 0:20 met at ~0:19.

## Iteration 2 – DB, LLM core, services (start ~0:22)

- Read the docs bundled in `node_modules` before coding:
  - AI SDK 7: `ai/docs` (`Output.object`, `NoObjectGeneratedError`, `timeout`, `MockLanguageModelV4` from `ai/test`);
  - provider docs: Google `thinkingConfig.thinkingLevel`; Groq `strictJsonSchema` and `reasoningEffort`, type `GroqLanguageModelChatOptions`;
  - Drizzle v1 typings: `drizzle({ client })`; migrations live in one folder per migration.
- DB layer:
  - `pg` Pool (`max: 1`, later raised to 3, `idleTimeoutMillis: 5000`) plus `attachDatabasePool` behind a lazy singleton;
  - Drizzle v1 schema following the plan: no `version`, no `failed`, `pending_request_id` and `locked_until`, a partial unique index on `decision_request_id`, a leader cache keyed by `prompt_version`;
  - first migration generated and applied locally.
- `generateStructured` over AI SDK `LanguageModel` links:
  - SDK retries off (`maxRetries: 0`), ~18 s per attempt, 40 s total;
  - `NoObjectGeneratedError` → our lenient parser → one repair on the same link → next link;
  - 429, timeout or 5xx → next link right away;
  - one JSON log line per attempt;
  - no own provider port (the plan).
- Schemas: turning points, plus two story schemas (consequence + next scenario, and final) that the server picks by round. Zod limits ~2× the prompt targets; nullable instead of optional because of Groq strict mode. `selectTurningPoints` falls back to medium confidence when fewer than two points are high.
- Env is now parsed lazily (`getEnv()`), so `next build` doesn't need runtime secrets. Empty values (`KEY=`) count as unset.
- Project switched to ESM (`"type": "module"`): the scripts use top-level await, and tsx was compiling them to CJS.
- pnpm 12 blocked the `esbuild` build script (a drizzle-kit/tsx dependency). Added `esbuild: false` to `allowBuilds` (denied, not approved); it works through its platform binary.
- pnpm 12 also added `minimumReleaseAgeExclude` entries on its own for very fresh `ai@7.1.0` packages. Flagged to the human.
- Tests: 29 offline tests, all passing on the first run:
  - lenient parser (fences, prose, braces inside strings, truncated JSON);
  - provider chain with `MockLanguageModelV4` (repair, fallback on schema failure, 429, timeout, all-fail, budget exhausted, empty chain);
  - turning-point selection;
  - health with mocked DB and env.
- `scripts/db-smoke.ts` (`pnpm db:smoke`) passes on local Postgres 19: create, single-query `getWithRounds` ordered by idx, another owner gets null, list newest-first, unique round index rejects a duplicate.
- First real LLM run (evening 04.12, free tier). Diagnostics:
  - `gemini-3.8-flash` hung for >60 s and returned 503 "high demand";
  - `gemini-3.5-flash-lite` answered once in 3 s, then returned 503;
  - `gemini-3.6-flash` (`thinkingLevel: minimal`) worked but slowly: ~27 s per turning-points call (~600 output tokens), 29.9 s for the heavy consequence + next-scenario call.
- Evidence-based changes:
  - chain → `gemini-3.5-flash-lite` → `gemini-3.6-flash` → Groq; a 503 is skipped in ~1 s;
  - attempt timeout 18 → 40 s, total budget 40 → 55 s (still < `maxDuration` 60 s < lock 90 s);
  - `GEMINI_THINKING_LEVEL` default `minimal`.
  - This overrides the plan (two links, ~40 s): the measurements came first.
- Quality check (Tim Cook): 1998 joining Apple, 2011 CEO, 2016 FBI encryption fight. All real, years correct, all `high` confidence. The consequence reacts to the concrete decision; the next scenario follows from it.
- Risk: Google is the only working vendor right now (the human could not log into the Groq console). A non-Google fallback is needed for the demo; in the UI, waiting states must cover ~30 s.
- Groq became available (the human got console access). Measured, Tim Cook turning points:
  - `gpt-oss-20b`: 0.6 s, but "joined Apple in 2005" (really 1998) with `confidence: high`;
  - `gpt-oss-120b`: 1.3–1.7 s, but Nadella's LinkedIn deal dated 2015 (really 2016) and two vague items;
  - Gemini `3.6-flash`: correct years (1998, 2011, 2016), 4–28 s depending on Google load.
  - Mistral and Cerebras were checked as alternatives and rejected: Mistral's free plan has no API access (402); Cerebras gives only a 30-day $5 trial that needs a card.
- Decision: **separate provider chains by purpose.**
  - `LLM_CHAIN_FACTS` (turning points): Gemini 3.6 Flash → 3.5 Flash-Lite → Groq 120b, accuracy first. Cached per leader, so the latency is paid once per name.
  - `LLM_CHAIN_STORY` (scenario/consequence): Groq 120b → Gemini, latency first. The ending's "what really happened" comes from the stored Gemini facts, not from the story model.
  - Verified end to end: facts 3.8 s (Gemini, correct), heavy story call 1.6 s (Groq).

- **Pause at 20:19** (human stepped away). All three reviews are finished; no fixes applied yet. Timer paused.
- **Resumed at 20:32.**
- Reviews of iterations 1–2 (code, performance, security, run in parallel). All high and medium findings in existing code were fixed; route-level items moved to iteration 3. Details in docs/verification-log.md §5. Rejected: pinning CI actions to SHAs (no secrets, read-only token).
- Tests 29 → 43. Real LLM run re-verified after the fixes.
- Decision: keep pnpm `minimumReleaseAgeExclude` for the exact fresh AI SDK versions (security review: narrow, exact pins; revisit once they pass the release-age window).
- **Stopped for the day at 20:46.** Timer at ~0:55 net (19:32 start, 13 min pause). Next: iteration 3 (game API, quota/CSRF protection) after Neon + Vercel env are set.
- 20:48: an AI re-review of the fix diff ran in the background; no human time.
- Re-review done: 2 high, 1 medium, 4 low (docs/verification-log.md §5, "Re-review"). Fixes pending, at the start of the next session.
- 06.12, off the timer: Neon set up (us-east-1, matching Vercel iad1). Migration applied and `db:smoke` 6/6 on Neon. Vercel env set; prod `/api/health` 200: db ok **610 ms** (first request, includes Neon resume and connect), both LLM chains configured, no missing keys.
- 06.12, off the timer: independent AI review (separate session, fresh context) of 45a03e9 → 4 items fixed (per-link Groq timeout 10 s, tolerant points/options limits, year ≤ current year, stale doc numbers); 2 deferred (cache only Gemini facts → iteration 5; jsonb `$type` → start of iteration 3). 54 tests.

## Iteration 3 – game API (timer resumed 19:47; ~0:55 used before)

- Built the game API:
  - session state machine (pure) and a spoiler-free public DTO;
  - claim / release / held-claim transactional writes;
  - replay → stored result;
  - routes for create / list / get / choose / decide with `maxDuration` 60, a budget derived from the request deadline, and `request.signal` → `abortSignal`;
  - anon cookie issued in the route handler; error format; 415 / 413 / 400 / 404 on bad input.
- First smoke run caught a **prompt bug**: a legitimate but unexpected move ("close our own factories, outsource to Asia") was rejected as off-topic (422). The rule was rewritten: accept any plausible leader decision and let the consequence show its cost; reject only non-decisions, abuse or rule changes.
- After the fix: smoke 15/15 locally on real LLMs. Create 3.6 s, each step 1.4–1.9 s, gibberish 422 without spending the round, replay 19 ms with no LLM call, another owner 404. Tests: 65.
- Three reviews (code, perf, security) launched in parallel.
- Reviews of iteration 3: no critical findings. Fixed the high finding and all medium ones (stuck lock on a failing choose save, reused requestId → paid 500 loop, rejected decisions not remembered, expired lock shown as generating, budget not counting DB time, no retry on writes after the LLM). Details in docs/verification-log.md. Added 9 Postgres integration tests (also in CI) and a migration (`rejected_request_id`, `rejected_nudge`).
- Independent AI review (separate session, fresh context) after iteration 3:
  - the Neon migration must run before the push;
  - the UI `requestId` rule (new id when the text changes or after a 422);
  - the global daily counter is never-cut, required before sharing.

  The global daily counter became required before the link is shared.
- Prod smoke 15/15 after the Neon migration and deploy. Iteration 3 closed at about 1:15 on the timer.
- CI after the iteration 3 push: 10 files, **74/74** tests, including the 9 Postgres integration tests running against the CI Postgres service.
- CI was red on `e019ad7`: biome found an unformatted `VERIFICATION.md` table. The agent edited a table cell and handed out the commit commands without running `pnpm lint:fix` / `pnpm check` first. The later commits were already formatted (CI 74/74). New rule: run `pnpm check` immediately before giving commit commands, including after doc-only edits.
- pnpm 12 reports `ai` and `drizzle-kit` "skills awaiting approval": these packages ship agent skills. Left unapproved on purpose, because third-party Claude files from node_modules are not used.

## Iteration 4: UI (06.12, timer from 20:18)

- The agent built the UI: a client API layer, start screen with 4 examples and "Your stories", turning-point cards, the scene with suggested options and a counter, consequence and running metrics, the ending with "What really happened", `/s/[id]` resume, waiting and error states, and the `requestId` reuse rule (same id only for a retry, a new id after a 422 or a text change).
- The agent played full games in a real browser (Chrome extension): a reload mid-game, a gibberish rejection, the session list. It found off-screen waiting indicators and a double-submit gap, and fixed both. One more wrong year from the model was logged (San Bernardino: 2015 instead of 2016).
- Reviews: no security findings. The performance review caught a paid retry loop on create, fixed by making create idempotent. The code review caught out-of-order polls and a dead "Check again". All fixed; details in docs/verification-log.md.

## Iteration 5: latency, cache, daily budget (06.12, from ~20:50)

- The agent diagnosed the 15–30 s create from dev logs: `gemini-3.6-flash` hangs until its 30–37 s timeout. Fix: a 10 s attempt timeout on any link that has a fallback.
- Added the leader cache (Gemini answers only), a global daily LLM-step counter with 429 + `Retry-After`, friendlier refusals and a warm-up script. Human review of the 4 examples found two questionable points: Cook "2001", Nooyi "2018 SodaStream".
- Reviews: the security and code reviewers both caught **cache poisoning** through the model's canonical name. Fixed by caching under the typed key only. Also fixed an invalid-row miss loop, silent cache errors, and sequential I/O on create.
- Split every file over 300 lines into modules (project rule). The split exposed a cleanup race between parallel DB test files.
- Timer paused at 21:01 on 06.12 (total about 2:09 of 4:00). Iteration 5 is handed over with a checklist.

## Iteration 6: final (timer resumed 07.12 15:10, ~2:09 used)

- 18 s attempt timeout on the first facts link, after an independent AI review saw a 15.3 s success that the old 10 s cap would cut.
- Per-client daily limit (hashed IP, 30 steps, later raised to 100), checked before the global cap. The human made it required scope after an independent AI review.
- The agent found that the local dev server had pointed at the **prod** database since 06.12 ~20:08. Browser checks and the "local" cache review had been running on prod. The human switched `.env.local` back and approved deleting the generated rows from the prod cache.
- The 4 example leaders are hand-curated (`pnpm curate`). 10 popular names were generated with `pnpm reviewed-cache generate`, reviewed by the agent for years and facts, and written to prod. Musk was evicted for a wrong date.
- Fact eval: 3.6 Flash vs Flash-Lite. Lite was less reliable, so only the primary facts link is cached now.
- Story quality pass with full games. Prompt fixes:
  - the player is the leader;
  - real people only in roles they held;
  - no invented deals or terms;
  - time only moves forward.

  The prompt now also passes the current scene's setting. After the fix, the replay timeline ran March 2019 → September 2019 → January 2020.
- Groq 429 and Gemini 503 hit at the same time under burst testing. The real quotas were read from the official docs (Groq 8K TPM is the bottleneck).
- README written in full.
- Three reviews (code, performance, security) in parallel: no critical or high findings. Fixed: IPv6 /64 keying, HMAC IP hash, rate_limits pruning, doc and script inconsistencies. Rejected: caching fallback answers (accuracy first). Details in docs/verification-log.md.
- Timer paused at 15:40 on 07.12. 20 min away from the keyboard are not counted, so iteration 6 counts as ~0:10 and the timer total is about 2:20 of 4:00.
- 07.12, after the independent AI pre-submission review (timer paused): limit on session creates, retryable code kept when the last link filters content, raw decision text stored, `waitUntil` for pruning, README cut to ~80 lines with time, product thinking and the reason for the protection, measurements moved to docs/verification-log.md.
