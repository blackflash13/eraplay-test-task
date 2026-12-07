# Verification

A short summary. Every check, review table and decision, with evidence, is in [docs/verification-log.md](docs/verification-log.md); section numbers below refer to it.

## Facts (§1, §12)

- An 8-name eval picked **Gemini 3.6 Flash** for turning points: correct years for 6 leaders, and it refused a fake name.
- Groq `gpt-oss-20b` and `gpt-oss-120b` gave wrong years with `high` confidence (Tim Cook joined Apple in 2005, LinkedIn deal in 2015), so model confidence is not trusted as a filter.
- Decisions:
  - facts and story run on separate model chains;
  - "what really happened" shows the stored facts, never story-model text;
  - only answers from the primary facts model are cached;
  - the 4 examples are hand-curated, and 10 popular names were reviewed before caching (Musk was rejected for a wrong date).

## Latency and availability (§2, §11, §12)

| Model                   | Result                                      |
| ----------------------- | ------------------------------------------- |
| `gemini-3.6-flash`      | 3.8–28 s per call, depending on Google load |
| `gemini-3.5-flash-lite` | often `503`, which fails over in ~1 s       |
| Groq `gpt-oss-120b`     | 1.3–1.7 s, stable                           |

- A hung model fails over after 18 s (facts) or 10 s (other links), within a 45 s budget.
- A cached example on prod opens in 0.2–0.4 s.

## Validation and safety (§3, §5, §9–§12)

- LLM output: structured output → Zod → one repair → next provider → 503 retryable.
- Idempotent `requestId` replays, one conditional `UPDATE` claim, no spoilers in the API, cross-owner 404.
- Daily limits: 100 LLM steps and 50 new sessions per hashed IP, 400 and 2,000 overall.

## Reviews (§5, §7, §9–§12)

- Code, performance and security AI reviews ran in parallel after every iteration, plus independent AI reviews in a separate session.
- Every confirmed high and medium finding was fixed or rejected with a reason.

## Tests and production (§4, §6, §12)

- 81 unit tests (LLM faked) and 17 integration tests on real Postgres, in GitHub Actions.
- Prod smoke after the last deploy: 15/15.

## Incident (§12)

The local dev server pointed at the prod database for about a day. It was found, the generated cache rows were removed, and the prod cache now holds only curated and reviewed rows.
