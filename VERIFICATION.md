# Verification log

Evidence of how this project was checked. Each entry says **what we checked → what we found → what we decided or fixed**. It is meant to be shown to reviewers: AI output was not trusted blindly, it was measured, split by purpose and corrected.

Legend: ✅ fixed · 🔀 changed design · 📌 deferred to a named iteration · ❌ rejected (with reason)

---

## 1. LLM factual accuracy: turning points (dates and facts)

Method: the same prompt (`tp-v1`) and the same leaders, run on each model. Each answer was checked by hand against public facts.

| Model                      | Leader        | Model output                                            | Reality                                               | Confidence the model gave  |
| -------------------------- | ------------- | ------------------------------------------------------- | ----------------------------------------------------- | -------------------------- |
| Groq `openai/gpt-oss-20b`  | Tim Cook      | Joined Apple in **2005**                                | **1998**                                              | `high` ❗                  |
| Groq `openai/gpt-oss-120b` | Tim Cook      | "Launch of Apple Watch" **2014**                        | Announced Sep 2014, shipped Apr **2015**              | `high` (ambiguous)         |
| Groq `openai/gpt-oss-120b` | Tim Cook      | "Strategic shift toward Services" 2015                  | Gradual, no single decision point                     | `high` (vague)             |
| Groq `openai/gpt-oss-120b` | Satya Nadella | Decision to acquire LinkedIn **2015**                   | Announced Jun **2016**                                | `high` ❗                  |
| Groq `openai/gpt-oss-120b` | Satya Nadella | "Cloud-first, AI-driven strategy" **2020**              | "Mobile-first, cloud-first" was announced in **2014** | `high` (vague, wrong year) |
| Gemini `gemini-3.6-flash`  | Tim Cook      | 1998 joins Apple · 2011 CEO · 2016 FBI encryption fight | All correct                                           | `high` ✅                  |

**Findings**

- A fast model gives wrong years **with `high` confidence**, so its self-reported confidence cannot be trusted as a filter on its own.
- Gemini 3.6 Flash was the only model that got every year right.

**Decisions**

- 🔀 Separate chains by purpose:
  - `LLM_CHAIN_FACTS` (turning points): Gemini first, accuracy first;
  - `LLM_CHAIN_STORY` (scenario/consequence): Groq first, latency first.
- 🔀 The ending's "what really happened" comes from the **stored facts** (Gemini), never from the story model.
- 🔀 Facts are cached per leader and prompt version. The 4 demo chips are pre-warmed, so their facts are generated and checked once, not on every play.
- ✅ Already in place: `selectTurningPoints` keeps `high`, falls back to `medium`, refuses with fewer than 2 points, and sorts by year.
- 📌 Still a known limitation, to be stated in the README: facts for less-famous leaders are not independently verified.

**Run-to-run variance, Gemini 3.6 Flash, same prompt (`tp-v2`, T 0.2), Tim Cook:**

- run A: 1998 joins Apple · 2011 CEO · 2016 FBI encryption;
- run B: years 2012 · 2016 · 2020;
- run C: 1998 · 2011 · 2015 "Pivoting toward a services-led model", which is vague and not a single decision.

**Finding:** even the accurate model picks different events between runs, and some of them are vague.

**Decisions**

- 🔀 The first validated answer per leader is frozen in `leader_cache`, so every player sees the same facts.
- 📌 Iteration 3: facts at temperature 0.
- 📌 Iteration 5: the 4 demo chips are pre-warmed and **reviewed by a human** before the demo.

## 2. LLM availability and latency (free tier, 04.12.2026 evening)

| Model                   | Result                                             |
| ----------------------- | -------------------------------------------------- |
| `gemini-3.8-flash`      | Hung > 60 s, then `503 high demand`                |
| `gemini-3.5-flash-lite` | 3 s once, then mostly `503` (fails in ~1 s)        |
| `gemini-3.6-flash`      | Works: 3.8–28 s per call, depending on Google load |
| Groq `gpt-oss-120b`     | 1.3–1.7 s, stable                                  |
| Groq `gpt-oss-20b`      | 0.6 s, but wrong facts (see §1)                    |

**Decisions**

- ✅ Per-attempt timeout raised from 18 to 40 s, total budget 55 s (later lowered to 45 s plus a deadline-derived budget, see §5), so it stays under `maxDuration` 60 s and the 90 s session lock.
- ✅ A `503` moves to the next link in about 1 s.
- 🔀 A second vendor (Groq) is now in both chains, because Google alone was a single point of failure for the demo.
- ❌ Mistral was rejected: its free plan has no API access (HTTP 402).
- ❌ Cerebras was rejected: only a 30-day $5 trial, and it needs a card.

## 3. Validation of LLM output

- Every LLM response is validated with Zod (`src/core/schemas/*`). Nothing is stored unless it passed validation.
- Failure path: SDK parse → lenient parser (strips the fence, takes the balanced JSON block) → **one** repair call with the Zod errors → next provider → `503 retryable`.
- Optional fields are expressed as `nullable` instead of `optional`, because Groq strict JSON Schema requires every key.
- Zod length limits are about twice the prompt's length targets. A slightly long answer still passes, and a runaway one does not.
- Years are integers from 1850 to the **current year**, so a future date (a hallucination) is rejected. This does not catch a plausible wrong year; that is what §1 is about.
- Tests: offline, with a mock model (29 at first; the current count is in the latest section below), cover success, fenced JSON, repair, fallback after a failed repair, 429, timeout, all providers failing, budget exhausted, and an empty chain.

## 4. Build and CI

| Check          | Finding                                                                                                                 | Fix                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| CI typecheck   | `TS2304 Cannot find name 'LayoutProps'`. It passed locally only because `.next/types` was left over from a local build. | ✅ `typecheck` = `next typegen && tsc --noEmit`, verified after `rm -rf .next` |
| pnpm 12        | esbuild build script blocked                                                                                            | ✅ explicitly denied (`allowBuilds: esbuild: false`); not needed               |
| drizzle-kit v1 | `strict` is not a valid config key                                                                                      | ✅ removed                                                                     |

## 5. Independent reviews of iterations 1–2 (agents, read-only, run in parallel)

### Security (done)

- Clean:
  - no secrets in tracked files or git history;
  - `pnpm audit` reports 0 vulnerabilities;
  - logs contain no keys or prompts;
  - no HTML sinks.
- ✅ **Prompt-tag sanitizer bypass, confirmed.** The input `</player_</player_decision>decision>` rebuilt the closing tag after one-pass removal. Fix: neutralize `<` and `>` in all user-derived text, including the leader name.
- ✅ Minimal security headers; `.gitignore` covers `.claude/` local files; `/api/health` result memoized for about 15 s.
- 📌 Iteration 3:
  - quota abuse: per-IP daily cap, count LLM attempts, cache hits are free, cap rejected decisions;
  - CSRF: 415 for non-JSON, Origin check;
  - HMAC-hashed IP;
  - fixed error messages;
  - no spoiler in GET before the end;
  - cache keyed only by user input.
- ❌ Pinning GitHub Actions to SHAs: CI has `contents: read`, no secrets and a frozen lockfile.

### Code review (done; findings verified by offline probes with a mock model)

| #   | Finding                                                                                                                                   | Evidence                                                    | Outcome                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | An accepted decision passed Zod with `nextScenario: null` or `ending: null`, or with an empty `outcome`. The prompt even suggested nulls. | `safeParse` succeeded on all three                          | ✅ `superRefine` ties the fields to `decisionAccepted`, the prompt rule is rewritten, and 5 schema tests added                                            |
| H2  | A slow link (~30 s) followed by a repair used the whole budget, so the Groq fallback never ran (503 after 55 s)                           | Budget arithmetic plus the SDK source                       | ✅ A repair runs only if it fits with ~8 s left for the next link; test added                                                                             |
| M1  | Truncated (`length`) and content-filtered output were "repaired", which is pointless, and `finishReason` was lost from the logs           | AI SDK 7.1 throws `NoObjectGeneratedError` before our check | ✅ `length` → next link with no repair; `content-filter` → stop, not retryable; `finishReason` and reasoning tokens are logged                            |
| M2  | The "budget exhausted" test passed without running anything (`primary.calls() === 0`)                                                     | Probe                                                       | ✅ The test now exercises a slow primary (3.2 s timeout in a 4 s budget); added tests for single repair, the repair prompt, the timeout code and `length` |
| M3  | The prompt-tag sanitizer could be bypassed (nested tags); the leader name and past decisions were not escaped                             | Probe                                                       | ✅ `<` and `>` are neutralized in all user text; past decisions are wrapped in tags; prompt `tp-v2`                                                       |
| M4  | The 55 s LLM budget left about 5 s for the claim, write and cold start under `maxDuration` 60 s                                           | Arithmetic                                                  | ✅ Default 45 s, plus `requestBudget()` derived from Vercel `getDeadline()` with a 6 s write reserve                                                      |
| L1  | Turning-point ids came from the model and could repeat                                                                                    | Code reading                                                | ✅ The server assigns `tp1..tp3`                                                                                                                          |
| L2  | `updated_at` never changed, so "my sessions" was sorted by creation time                                                                  | Code reading                                                | ✅ `$onUpdate`; raw claim SQL must set it (noted)                                                                                                         |
| L5  | `retryable: true` even for `NO_PROVIDER`                                                                                                  | Code reading                                                | ✅ Now false for `NO_PROVIDER` and `CONTENT_FILTERED`                                                                                                     |
| L6  | A timeout wrapped in `APICallError.cause` was logged as `PROVIDER_ERROR`                                                                  | SDK source                                                  | ✅ The `cause` chain is walked                                                                                                                            |
| L7  | Typos in the chain config were dropped silently; invalid env made health return an HTML 500                                               | Code reading                                                | ✅ Warning log; JSON `MISCONFIGURED` without variable names                                                                                               |
| L3  | A rejected decision (422) is not stored, so a replay calls the LLM again                                                                  | Design                                                      | 📌 Iteration 3                                                                                                                                            |
| L4  | A non-UUID id leads to Postgres 22P02 and a 500                                                                                           | Design                                                      | 📌 Iteration 3: `z.uuid()` in the handlers                                                                                                                |

### Performance (done)

| Finding                                                                                                                                       | Outcome                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The LLM budget started at the LLM call, not at the request; with a cold start, Neon resume and write it could pass 60 s and leave a 90 s lock | ✅ `requestBudget()` from `getDeadline()`; 📌 `maxDuration = 60` and `request.signal` → `abortSignal` in the iteration-3 routes (`abortSignal` already supported) |
| Repair on a slow link blocked the fallback; repair also ran on truncated or filtered output                                                   | ✅ (same fix as code review H2/M1)                                                                                                                                |
| pg pool: no query timeout and no keepAlive; with `max: 1` one stuck socket blocked the whole instance                                         | ✅ `max: 3`, `query_timeout: 8 s`, `keepAlive`, connect timeout 5 s                                                                                               |
| Token cap (1,500) below the Zod maximum; `points.max(4)` while the prompt said 3                                                              | ✅ `max(3)`, prompt says "exactly 3", caps 2,500; reasoning tokens now logged (Gemini `minimal` showed 0, Groq ~43)                                               |
| `/api/health` pings the DB on every call; a monitor would keep Neon awake (~180 of 100 CU-hours per month)                                    | ✅ DB check memoized for 15 s; documented "no uptime monitor"                                                                                                     |
| Index coverage for the planned claim and idempotency lookups                                                                                  | Checked: all covered by the PK and unique indexes; no new indexes                                                                                                 |
| `rate_limits` grows without bound                                                                                                             | 📌 Iteration 3: opportunistic cleanup                                                                                                                             |

### Re-verification after the fixes

- `pnpm check`: lint + typecheck + **43 tests** green (was 29).
- `pnpm db:generate`: no schema changes; `pnpm db:smoke`: 6/6.
- Real run:
  - facts: Gemini 3.6 Flash in 4.0 s, `reasoningTokens: 0`;
  - story: Groq 120b in 1.6 s with the new `superRefine` schema;
  - strict JSON Schema accepted the refined schema.

### Re-review of the fixes (code review, off the timer)

| #     | Finding                                                                                                                                                                                                                                                                                                                                                                             | Evidence                                                                                | Outcome                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| H1    | A _hanging_ first attempt still took up to 40 s of the 45 s budget, so the third link (Groq) was never reached. The earlier fix limited only repairs.                                                                                                                                                                                                                               | Probe: hanging primary + instant fallback → `BUDGET_EXHAUSTED`, fallback called 0 times | ✅ First attempts and repairs keep `nextLinkReserveMs` for later links; test: hanging primary → fallback answers |
| H2    | Gemini maps RECITATION (common on factual text) to `content-filter`, so the chain stopped with a non-retryable error before Groq                                                                                                                                                                                                                                                    | `@ai-sdk/google` `mapGoogleFinishReason`                                                | ✅ content-filter skips the repair and moves on; `retryable: false` only if the last link filtered too; 2 tests  |
| New   | **A latent bug found while fixing H1:** the AI SDK rejects a _fractional_ `timeout` before calling the model. `remaining` comes from `performance.now()`, so any attempt whose timeout was capped by the remaining budget failed instantly as `PROVIDER_ERROR`, and a fallback after a slow link could never answer. Unit tests missed it because their budgets were whole numbers. | 6 tests failed after the change; a debug log showed `PROVIDER_ERROR` with 0 model calls | ✅ `Math.floor` on the timeout; regression test with a fractional budget                                         |
| M1    | The health route no longer logged an invalid-env error                                                                                                                                                                                                                                                                                                                              | Code reading                                                                            | ✅ Logged as `env_invalid` (names and issues only, never values)                                                 |
| L1–L3 | No dedup of concurrent health pings; `requestBudget` untested; leader name not sanitized in the final prompt                                                                                                                                                                                                                                                                        | Code reading                                                                            | ✅ The in-flight ping is shared; 3 `requestBudget` tests; name sanitized                                         |
| L4    | A refusal is not zeroed (metrics, continuation)                                                                                                                                                                                                                                                                                                                                     | Code reading                                                                            | 📌 Iteration-3 game logic                                                                                        |
| —     | superRefine schemas still give a valid strict JSON Schema; the sanitizer closes the bypass; headers and pg settings are correct                                                                                                                                                                                                                                                     | Probes                                                                                  | Checked, fine                                                                                                    |

**Live confirmation (Satya Nadella, facts chain):**

- Gemini 3.6 Flash hung and was cut at **37 s**, the cap set by the new reserve;
- Flash-Lite got the 3 s minimum and also timed out;
- **Groq answered in 1.6 s**, 41.6 s in total.

Before these fixes this request would have ended in a 503. After them, `pnpm check` is green with **50 tests** (was 43).

## 6. Production environment

| Check                                                                                                               | Result                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Neon migration (direct URL)                                                                                         | applied                                                                                                  |
| `db:smoke` against Neon (pooled URL)                                                                                | 6/6 ✓, test rows cleaned up                                                                              |
| Prod `/api/health` after setting the Vercel env                                                                     | 200: `db.ok` in **610 ms** on a cold first request; facts and story chains configured; `missingKeys: []` |
| `pg` warning: `sslmode=require` is treated as `verify-full` today (safe), but will get libpq's weaker meaning later | 📌 Use `sslmode=verify-full` explicitly in the URLs                                                      |

## 7. External review of the state at commit a9f2eb6 (off the timer)

| #   | Finding                                                                                                                              | Outcome                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Groq is first in the story chain (~2 s), but if it hung, the shared 40 s attempt timeout kept the player waiting up to ~37 s         | ✅ **Per-link** timeout: Groq links 10 s, Gemini keeps 40 s. It is per link rather than per purpose, because Gemini is also a fallback in the story chain. Test: a hanging fast link fails over in < 1 s |
| 2   | If Gemini is down, the facts come from Groq 120b, which confuses years (§1), and the cache has no TTL, so they would be kept forever | 📌 Iteration 5: write to `leader_cache` only when `model` is `google:*`; serve Groq facts uncached                                                                                                       |
| 3   | `points.max(3)` made a 4th point from Gemini cost a repair call (4–28 s)                                                             | ✅ `max(5)`; `selectTurningPoints` keeps the model's first 3 (later corrected, see §8); test                                                                                                             |
| 4   | `suggestedOptions` had to be exactly 3, so 2 or 4 cost a repair                                                                      | ✅ `min(2).max(4)`; test                                                                                                                                                                                 |
| 5   | jsonb columns lack `.$type<…>()`, so iteration 3 would need casts from `unknown`                                                     | 📌 First step of iteration 3                                                                                                                                                                             |
| 6   | Stale numbers here (55 s, 29 tests); a 1850–2100 year range let 2090 pass                                                            | ✅ Numbers updated; year capped at the current year (future = hallucination); test                                                                                                                       |

Live re-check (06.12, Tim Cook):

- Gemini 3.6 Flash returned **503 after 34 s**; Flash-Lite timed out at 3 s; Groq answered in 1.4 s, 38.4 s in total.
- The strict JSON Schema with the new limits was accepted.
- This is exactly item 2: on a bad Gemini day the facts come from Groq. So pre-warming and human review of the demo chips (iteration 5) matter, as does the "only cache Gemini facts" rule.

## 9. Iteration 3: game API, end-to-end (local DB, real LLMs)

| Check                                               | Result                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First smoke run                                     | ✗ round 2: **a legitimate but unexpected decision** ("close our own factories, move to contract manufacturing") was rejected as off-topic (422). Fixed the prompt rule: accept any plausible leader decision and let the consequence show its cost; reject only non-decisions, abuse or rule changes |
| Smoke after the fix (`pnpm smoke`)                  | **15/15** ✓                                                                                                                                                                                                                                                                                          |
| Create session (facts, Gemini)                      | 3.6 s                                                                                                                                                                                                                                                                                                |
| Choose → round 1, decide ×3 (Groq)                  | 1.4–1.9 s each                                                                                                                                                                                                                                                                                       |
| Gibberish decision                                  | 422 `DECISION_REJECTED` with a nudge; round not spent, status back to `awaiting_decision`                                                                                                                                                                                                            |
| Replay of the last decide with the same `requestId` | 200 in **19 ms**, no LLM call, no extra round                                                                                                                                                                                                                                                        |
| Spoiler before the end                              | absent from every response; revealed only for the chosen point after `ended`                                                                                                                                                                                                                         |
| Another owner's cookie                              | 404                                                                                                                                                                                                                                                                                                  |
| Unit tests                                          | 65 ✓ (state machine, DTO spoiler rules, claim classification, prompt has no spoiler)                                                                                                                                                                                                                 |

## 8. Prod: first DB request after idle (external review finding)

| Check                                              | Result                                                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Report                                             | The first `/api/health` request after about 3 min idle returned 503 `db: error`; the following requests returned 200. Not reproduced by us before the fix                                                    |
| Fix                                                | `withDbRetry`: one retry on connection-level errors (dead socket, Neon idle close, connect timeout), never on SQL errors or query timeouts. Logs record error names and codes. 4 tests                       |
| Re-check on prod with the fix deployed (`3e638b9`) | After **7 min idle**: 200, `db ok` in **607 ms** (cold: instance plus Neon resume), 2.1 s total; the next requests took 0.39 s. If the dead-socket retry fired, the Vercel logs would show a `db_retry` line |
| Selection order                                    | `selectTurningPoints` now keeps the model's first 3, then sorts by year; sorting first dropped the most recent, often best-known events                                                                      |

### Iteration 3: three independent reviews (code, performance, security) and the fixes

The reviewers verified with offline probes against the local DB and fake LLMs. Overlapping findings are merged.

| #   | Finding (who)                                                                                                                                                                                                                                                                                      | Evidence                                | Outcome                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | choose: a failing save after the LLM left the session `generating` for 90 s and returned 500 "retryable"; the retry got IN_PROGRESS while nothing was generating (code)                                                                                                                            | Probe: save throws 40P01 → status stuck | ✅ choose releases on any error after the claim; test                                                                                                                                                                                         |
| 2   | A `requestId` reused for another step (choose → decide, or round N → N+1) called the LLM, then hit a unique index → 500 "retryable", every retry paid again (code, security)                                                                                                                       | Probe: 3 calls → 3 LLM calls, 3× 500    | ✅ The claim refuses ids that already left a result (`NOT EXISTS`); the miss path returns 409 `REQUEST_ID_REUSED` with 0 LLM calls; 23505 → 409 as a backstop; test                                                                           |
| 3   | A rejected decision (422) was not stored, so its replay called the LLM again and could flip to accepted (all three)                                                                                                                                                                                | Probe: 3× 422 → 3 LLM calls             | ✅ `rejected_request_id` + `rejected_nudge` (migration); the replay returns the same 422 without an LLM call; test                                                                                                                            |
| 4   | An expired lock was shown as `generating` forever, so the UI would poll forever (code)                                                                                                                                                                                                             | Probe                                   | ✅ `effectiveStatus()` in the DTO → `choosing` / `awaiting_decision`; the claim accepts the re-submit; test                                                                                                                                   |
| 5   | The LLM budget was computed at route entry; the claim and load time were not subtracted (code, performance)                                                                                                                                                                                        | Code reading                            | ✅ The budget is a factory evaluated right before each LLM call                                                                                                                                                                               |
| 6   | Writes after the LLM were not retried, so a short DB blip lost a paid result (performance)                                                                                                                                                                                                         | Code reading                            | ✅ `withDbRetry` on save, release and create (safe: held-claim guard, app-generated session id + `ON CONFLICT DO NOTHING`); a lost save resolves as a replay, not STALE                                                                       |
| 7   | A claim retried after its commit was lost locked out its own request for 90 s (performance, security)                                                                                                                                                                                              | pg semantics                            | ✅ The retry passes `attempt`; a retried claim accepts its own pending claim                                                                                                                                                                  |
| 8   | The final-round prompt contains the real outcome; a "reject and tell me what happened" decision could leak it through the nudge (code, security)                                                                                                                                                   | Prompt reading                          | ✅ The final round never echoes a model nudge (fixed text)                                                                                                                                                                                    |
| 9   | Model-generated text (facts, scenarios, outcomes) went back into prompts unescaped (security)                                                                                                                                                                                                      | Code reading                            | ✅ Sanitized like user text                                                                                                                                                                                                                   |
| 10  | `request.signal` aborted a paid generation on client disconnect, so its retry paid again (performance, code)                                                                                                                                                                                       | Design                                  | ✅ choose and decide no longer abort; create still does                                                                                                                                                                                       |
| 11  | Neon woke only after the slow facts call (performance)                                                                                                                                                                                                                                             | Code reading                            | ✅ DB warm-up runs in parallel with the facts call; pool idle timeout 10 s (longer than a typical LLM call)                                                                                                                                   |
| 12  | decide re-read the session the claim had already returned (performance)                                                                                                                                                                                                                            | Code reading                            | ✅ Rounds-only query                                                                                                                                                                                                                          |
| 13  | `readJson` buffered the body before the size check (security, code)                                                                                                                                                                                                                                | Code reading                            | ✅ Early 413 on a declared `Content-Length`; actual size still checked                                                                                                                                                                        |
| 14  | The game service had no tests; races were covered only by probes (code)                                                                                                                                                                                                                            | —                                       | ✅ 9 integration tests on real Postgres with fake LLMs (full game, replay, reused id, rejected replay, LLM failure → retry, failing save, concurrent same id, expired lock, IDOR). Runs locally (`pnpm test:db`) and in CI (Postgres service) |
| —   | Unicode lookalikes (`＜＞`, bidi characters) in the sanitizer; the `__Host-` cookie prefix; a one-statement CTE for decide                                                                                                                                                                         | —                                       | 📌 Low value for the demo; noted                                                                                                                                                                                                              |
| —   | Checked clean: IDOR on every route, error responses (no SQL / attempts / prompts), spoiler on every path, 415 / 413 / 400 / 404, no-store, `make_interval` with a bound parameter, `$onUpdate` versus an explicit `updatedAt`, no transaction held across the LLM, no nested `db` in a transaction | Probes                                  | —                                                                                                                                                                                                                                             |

**After the fixes:** 65 unit tests and 9 DB integration tests are green; a real-LLM `pnpm smoke` run passed 15/15 (create 3.2 s, steps 1.3–1.7 s, replay 56 ms).

**Production (after the Neon migration and deploy):** `pnpm smoke https://eraplay-test-task.vercel.app` → **15/15** ✓.

- create 3.7 s; choose 1.5 s; decides 1.6–1.9 s; gibberish 422 in 0.9 s;
- replay 203 ms (no LLM call); another owner 404; resume via GET.
- CI: 74/74 tests. The 9 game-service integration tests ran against the Postgres service in GitHub Actions, not skipped.

## 10. Iteration 4: UI, checked in a real browser (local server, real LLMs)

| Check                                                                 | Finding                                                                                                               | Outcome                                                                                                        |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Full game by clicks (Satya Nadella → 2019 OpenAI → 3 rounds → ending) | Works; "What really happened" shown only on the ending screen                                                         | ✅                                                                                                             |
| Page reload in round 2                                                | The same round and scene come back from the server                                                                    | ✅                                                                                                             |
| Gibberish decision ("asdf qwer zxcv")                                 | 422 nudge shown under the textbox, text kept, round not spent; the corrected text went through with a new `requestId` | ✅                                                                                                             |
| "Your stories" on the home page                                       | The finished session is listed                                                                                        | ✅                                                                                                             |
| Waiting indicator for choose                                          | Rendered below the cards, off screen                                                                                  | ✅ Waiting and error boxes scroll into view; a new round scrolls to the top                                    |
| Long suggested options                                                | Multi-line chips were centred and hard to read                                                                        | ✅ Left-aligned                                                                                                |
| Double click on submit                                                | Two clicks in one frame could pass the `busy` state check                                                             | ✅ Synchronous in-flight ref guard                                                                             |
| Facts: Tim Cook, "The San Bernardino FBI Dispute"                     | The model said **2015**. The shooting was in Dec 2015; the court order and Apple's refusal were in **Feb 2016**       | 📌 Another wrong-year case (see §1). The leader cache in iteration 5 lets a human review the 4 example leaders |
| Latency: create for Tim Cook                                          | ~25 s this time (Gemini slow), against 3–4 s in the smoke runs                                                        | 📌 The UI shows elapsed seconds and "still working" after 15 s; iteration 5 caches the 4 examples              |
| `pnpm build`                                                          | `/` static, `/s/[id]` partial prerender (params awaited inside Suspense)                                              | ✅                                                                                                             |

### Iteration 4: three independent reviews (code, performance, security) and the fixes

| #   | Finding (who)                                                                                                                                                                                                                                                          | Evidence                                         | Outcome                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | "Try again" after a failed create (network error or 504) made a new paid facts call, and two at once if the first was still running (performance, code)                                                                                                                | `POST /api/sessions` had no id                   | ✅ The client sends `requestId`, which becomes the session id. The server returns the stored session for a repeated id before any LLM call. Integration test: a second create with the same id makes 0 extra facts calls |
| 2   | The poll used `setInterval`, so a slow GET could resolve after a newer one and roll the session back; the remounted scene lost typed text (code, performance)                                                                                                          | Code reading                                     | ✅ Chained `setTimeout` (the next poll starts after the previous one returns) plus a load sequence number (stale responses are ignored)                                                                                  |
| 3   | "Check again" after 60 s of polling never restarted polling, leaving an endless spinner and disabled buttons (code, performance)                                                                                                                                       | Effect dependencies unchanged                    | ✅ The button resets the poll start; the effect depends on it                                                                                                                                                            |
| 4   | A failed reload after 409 STALE showed nothing (code)                                                                                                                                                                                                                  | `loadFailure` is rendered only without a session | ✅ An error box with a retry                                                                                                                                                                                             |
| 5   | 409 `CONFLICT` (unique-key backstop) was a dead end (code)                                                                                                                                                                                                             | —                                                | ✅ Treated like STALE: reload                                                                                                                                                                                            |
| 6   | A 503 with `retryable: false` had no retry button and a new id (code)                                                                                                                                                                                                  | —                                                | ✅ A 503 always reuses the id and offers a retry                                                                                                                                                                         |
| 7   | The live region re-announced the seconds counter every second (code, accessibility)                                                                                                                                                                                    | —                                                | ✅ The counter is `aria-hidden`                                                                                                                                                                                          |
| 8   | Duplicate React keys if the model repeats an option or candidate (code)                                                                                                                                                                                                | —                                                | ✅ Options are de-duplicated before rendering                                                                                                                                                                            |
| 9   | The CSP had only `frame-ancestors`; `X-Powered-By` exposed the framework (security, info)                                                                                                                                                                              | `curl -I`                                        | ✅ Added `object-src 'none'; base-uri 'none'; form-action 'self'`; `poweredByHeader: false`. A full `script-src` needs nonces (dynamic rendering), so it is not done at this scope                                       |
| —   | The session page waits for hydration before its GET (performance, low)                                                                                                                                                                                                 | —                                                | 📌 One extra round trip on resume; not worth the complexity now                                                                                                                                                          |
| —   | Checked clean: XSS (no HTML sinks; model text rendered as text nodes), open redirect, spoiler before the end, IDOR via `/s/[id]`, CSRF (415 for non-JSON, SameSite=Lax, no CORS), Referer, error messages, RNG for request ids, no zod/drizzle/AI SDK in client chunks | curl, chunk search                               | —                                                                                                                                                                                                                        |

**After the fixes:** 65 unit tests plus 10 DB integration tests are green, `pnpm build` passes, and a real-LLM smoke run passed 15/15.

### Iteration 4: external review follow-ups

| #   | Finding                                                                                                              | Outcome                                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2   | No request limit yet, and the UI makes the endpoints easy to hit                                                     | 📌 Global daily counter in iteration 5, before the link is shared (PLAN §15)                                                                     |
| 3   | Polling stopped at 60 s while the lock lives 90 s, so after a crashed function the player had to click "Check again" | ✅ The poll limit is `LOCK_SECONDS + 5` s; `LOCK_SECONDS` moved to `src/core/limits.ts`                                                          |
| 4   | The `requestId` rule lived inside components, untested                                                               | ✅ Pure `nextAttempt` / `isReusableFailure` in `src/ui/request-id.ts`, used by both screens; 4 unit tests                                        |
| 5   | 500 / 80 / 3 / 2 limits duplicated in the UI and routes                                                              | ✅ One `src/core/limits.ts` with no dependencies, imported by the UI, routes, prompts and service; client chunks still contain no zod or drizzle |
| 6   | A failed "Your stories" load silently hides the list                                                                 | 📌 Accepted for the demo; noted in the README                                                                                                    |
