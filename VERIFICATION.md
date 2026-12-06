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
| 3   | `points.max(3)` made a 4th point from Gemini cost a repair call (4–28 s)                                                             | ✅ `max(5)`; `selectTurningPoints` keeps the model's first 3 (later corrected, see §8); test                                                                                                                                        |
| 4   | `suggestedOptions` had to be exactly 3, so 2 or 4 cost a repair                                                                      | ✅ `min(2).max(4)`; test                                                                                                                                                                                 |
| 5   | jsonb columns lack `.$type<…>()`, so iteration 3 would need casts from `unknown`                                                     | 📌 First step of iteration 3                                                                                                                                                                             |
| 6   | Stale numbers here (55 s, 29 tests); a 1850–2100 year range let 2090 pass                                                            | ✅ Numbers updated; year capped at the current year (future = hallucination); test                                                                                                                       |

Live re-check (06.12, Tim Cook):

- Gemini 3.6 Flash returned **503 after 34 s**; Flash-Lite timed out at 3 s; Groq answered in 1.4 s, 38.4 s in total.
- The strict JSON Schema with the new limits was accepted.
- This is exactly item 2: on a bad Gemini day the facts come from Groq. So pre-warming and human review of the demo chips (iteration 5) matter, as does the "only cache Gemini facts" rule.
