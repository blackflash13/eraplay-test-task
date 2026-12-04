# Turning Points

Step into the shoes of a famous business leader and make the decisions that shaped their career. Built for the Eraplay engineering challenge (4-hour timebox).

> Work in progress. The full README (technical decisions, AI usage, verification) comes in the final iteration.

## Local development

Requires Node 26 (`.node-version`), pnpm 12 and Docker.

```bash
pnpm install
cp .env.example .env.local
docker compose up -d --wait   # Postgres 19 on 127.0.0.1:5434
pnpm dev                      # http://localhost:3000, health: /api/health
pnpm check                    # biome + tsc + vitest
```
