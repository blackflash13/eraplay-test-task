@AGENTS.md

# Project rules – Turning Points (Eraplay engineering challenge)

AI mini app: enter a business leader → 2–3 real career turning points → short scenario → player types a decision → AI consequence → 3 rounds → ending with "what really happened". Sessions persist and resume. Product spec: `SPEC.md`. Process log: `NOTES.md`.

## Hard rules

- **No git commits or pushes by agents.** Prepare changes and propose commit messages; the human commits.
- **No automation that runs code by itself:** no git hooks, pre-commit, Claude Code hooks, cron, launch agents. Secret scanning is a manual command.
- **No installs outside project dependencies** (global packages, runtimes, brew, corepack enable) without the human approving the exact command.
- **Secrets** live only in `.env.local` and Vercel env. `.env*` is git-ignored; `.env.example` documents variables. Never print key values.
- **Work in iterations.** Do only the current iteration's scope → `pnpm check` → **code review, performance audit and security review by independent agents (in parallel), fix confirmed findings** → hand over a ≤5-min manual checklist and 1–4 commit messages → stop and wait.
- Never invent free-tier limits, model ids or API parameters: verify in official docs and record the source.

## Stack (December 2026)

Node 26 LTS · pnpm 12 · Next.js 16.5 (App Router, route handlers, Cache Components) · TypeScript 7 (native `tsc`) · Biome 2.6 · Zod 4 · AI SDK 7 (Gemini free tier → Groq fallback) · Drizzle v1 + `pg` + Neon Postgres (Postgres 19; local via docker compose on port 5434) · Vitest 5 · GitHub Actions · Vercel Hobby.

## Architecture

- `src/core/*` – framework-free domain: `schemas/` (Zod, single source for API + LLM), `session/` (state machine), `prompts/`, `llm/` (`generateStructured` over AI SDK `LanguageModel`s: two-link chain, Zod, one repair). Must not import `next/*` or DB code; depending on the AI SDK library is allowed.
- `src/server/*` – adapters: `db/` (pool + Drizzle), `llm-providers/` (AI SDK adapters), `repositories/`.
- `src/app/*` – thin shell: pages and route handlers only (no Server Actions for the API). Handlers validate input with Zod, call core/server, map errors to `{ error: { code, message, retryable } }`.
- GET route handlers that must not be prerendered call `await connection()` (Cache Components).

## Conventions

- Validate at every boundary: env (`src/env.ts`), request bodies, LLM output.
- LLM output: never trust raw JSON; Zod → one repair → next provider → 503 retryable.
- Idempotency: mutating game endpoints take a client `requestId`; a replay returns the stored result without a new LLM call.
- Session claim: one conditional UPDATE on `current_round` + expected status (or an expired `locked_until`), storing `pending_request_id`; no `version` column and no `failed` status. On a caught LLM error, restore the previous status and return 503 retryable.
- DB calls that are safe to repeat (reads, the conditional claim) go through `withDbRetry`: one retry on connection-level errors only (dead socket after a frozen instance or Neon idle close).
- Tests are offline (LLM faked); `tests/**/*.test.ts`. Run `pnpm check` (biome + tsc + vitest) before handing over.
- Record every check with evidence in `VERIFICATION.md` (what was checked → finding → fix/decision): LLM fact errors (e.g. wrong years), validation, review findings, CI failures.
- Log significant AI-process steps in `NOTES.md` (what the agent generated, what review caught, what was rejected, time).
