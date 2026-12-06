# Turning Points

Step into the shoes of a famous business leader and make the decisions that shaped their career. Built for the Eraplay engineering challenge (4-hour timebox).

> Work in progress. The full README (technical decisions, AI usage, verification) comes in the final iteration.

## Product decisions

- **Only business leaders.** The brief asks for "any well-known business leader" and a "business scenario". The turning-points step classifies the name first:
  - a business leader gets 3 documented turning points;
  - a person who is not primarily a business leader (for example a head of state) gets a refusal (`NOT_BUSINESS_LEADER`);
  - an unknown name gets `UNKNOWN_LEADER`;
  - an ambiguous name gets "Did you mean" candidates.

  A refusal costs one LLM call and creates no session. Borderline cases (for example a politician with a business past) are left to the model: business must be the main part of the person's career.

- **Known limitation:** if loading "Your stories" fails, the list is hidden rather than shown as an error. Starting a new story still works, and an open story still resumes through its `/s/<id>` link.

## Local development

Requires Node 26 (`.node-version`), pnpm 12 and Docker.

```bash
pnpm install
cp .env.example .env.local
docker compose up -d --wait   # Postgres 19 on 127.0.0.1:5434
pnpm dev                      # http://localhost:3000, health: /api/health
pnpm check                    # biome + tsc + vitest
```
