# Turning Points

[![CI](https://github.com/blackflash13/eraplay-test-task/actions/workflows/ci.yml/badge.svg)](https://github.com/blackflash13/eraplay-test-task/actions/workflows/ci.yml) **Live demo:** https://eraplay-test-task.vercel.app

Play a business leader at a real turning point of their career.

1. Pick an example or type a name to get 3 real turning points, then choose one.
2. In each scene, type your decision in your own words and the AI writes what follows.
3. After 3 rounds you get an ending and **what really happened**.

Stories are saved and resume on reload or via `/s/<id>`. One unedited game: [docs/sample-story.md](docs/sample-story.md).

**Time:** about 4:20 over three sessions (04, 06 and 07.12):

- ~2:20 on the six planned iterations;
- ~2:00 on review rounds, the fixes they found and production setup (Neon, Vercel).

The session log, with the commits as evidence, is in [NOTES.md](NOTES.md#time-log).

In a strict 4 hours I would have cut:

- the per-IP limits;
- the curated cache;
- the third model link.

## Product thinking

- **Core loop:** pick a leader, then a turning point. Then, three times, read the scene, decide in your own words and see the consequence. Finally, compare your path with history.
- **Metrics I would watch:**
  - start → finish rate;
  - rounds per session;
  - share of players who start another leader.
- **Next product steps:**
  - a shareable ending card;
  - a character (board member, rival) who remembers your earlier decisions;
  - tension that builds across rounds through the metrics.
- **Cut on purpose:**
  - accounts;
  - streaming text;
  - images and voice;
  - historical figures beyond business;
  - more than one language.

  The time went into a demo that does not break: real facts, resumable sessions, no double charges.

## Technical decisions

- **One Next.js 16.5 app on Vercel**, with route handlers as a plain HTTP API.
  - `src/core` (schemas, state machine, prompts, LLM client) has no Next or DB imports.
  - `src/server` holds the Postgres and AI-provider adapters, so a Fastify or DynamoDB port only swaps the adapters.
- **Safe steps.** Each step claims the session with one conditional `UPDATE`. Each request carries a `requestId`, so double clicks, retries and two tabs never create a duplicate round or a second LLM call.
- **LLM output is never trusted.** Structured output → Zod → one repair → next provider → "Try again".
- **Models chosen by measurement.**
  - Facts: Gemini 3.6 Flash first, because Groq got years wrong.
  - Story: Groq first, because it answers in ~1.5 s.
  - The "what really happened" panel shows the stored facts; the story model only writes the comparison with your path.
- **Leader cache.** Turning points are cached per typed name, and only from the primary facts model. The 4 examples are hand-curated; 10 popular names were fact-checked before caching.
- **Why so much protection for a demo:** the link is public and runs on free-tier keys, so one script could burn the daily quota or fill the free database.
  - **LLM steps:** 100 per IP per day, 400 overall.
  - **New sessions:** 50 per IP per day, 2,000 overall.
  - **Provider failover:** after 18 s or 10 s.
  - **IP storage:** hashed only.

## How AI was used

Claude Code was the engineer; I was product owner and reviewer. Full log: [NOTES.md](NOTES.md).

- **Rules:** [CLAUDE.md](CLAUDE.md) forbids agent commits, installs and automation, and requires checking every model id and limit in official docs.
- **Iterations:** scope → `pnpm check` → **code, performance and security review agents in parallel** → fixes → manual check → human commit.
- **Review caught:**
  - a lock hole in the planned design;
  - a paid retry loop;
  - cache poisoning via the model's canonical name;
  - out-of-order polling;
  - session creation that bypassed limits.
- **Where the agent was wrong:**
  - it installed a global tool without approval;
  - it gave commit commands before running the formatter;

  Each became a rule or a logged fix.

- **Incident:** for about a day the local `.env.local` pointed at the production database, so local checks ran on prod data. The agent found it during a review; the URL was switched back, generated cache rows were removed, and the scripts that write to prod now need an explicit `TARGET_DATABASE_URL`.

## How results were verified

Evidence for every check is in [VERIFICATION.md](VERIFICATION.md).

- **Tests:** 81 unit tests with faked LLMs and 17 integration tests on real Postgres, all in GitHub Actions.
- **Smoke:** a full game through the API with real models, locally and on prod.
- **Fact eval:** Gemini 3.6 Flash gave correct years for 6 leaders and refused a fake name. Flash-Lite returned 503s and doubtful dates, so it is never cached. Cached names were reviewed, and Musk was rejected for a wrong date.
- **Story quality:** full games were read as a player. Fixed anachronisms, the leader appearing as a separate character, invented deal terms and time going backwards.

## Limitations

- Facts for uncached names come from an LLM: constrained and measured, but not guaranteed.
- Scenes are game fiction: numbers and minor characters are invented, and a scene can stretch the period (see the sample story).
- Groq's free 8K tokens per minute is the real ceiling. A retry after 429/503 is safe but counts as a step.
- The per-IP limit relies on Vercel's headers, and an office behind one NAT shares it.

## Local development

```bash
pnpm install && cp .env.example .env.local
docker compose up -d --wait   # Postgres 19 on 127.0.0.1:5434
pnpm db:migrate && pnpm dev   # http://localhost:3000
pnpm check && pnpm test:db    # unit + integration tests
```
