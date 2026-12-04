# SPEC – Turning Points

## Problem

Let a visitor step into the shoes of a well-known business leader at a real turning point of their career, decide what to do, and see an AI-generated consequence – a small version of Eraplay's interactive edutainment.

## Users and success

- **Users:** Eraplay reviewers and CEO opening a public link, possibly days later, on desktop or phone.
- **Success:** the full story can be played without errors; turning points are real (correct people, events, years); the story reacts to the player's decision and stays coherent; sessions can be resumed.

## User flow (v1)

1. Enter a leader's name (or pick an example chip).
2. AI returns 2–3 real turning points (year, title, context, stakes).
3. Pick one → short second-person scenario (~100 words) with stakes and 3 suggested options.
4. Type a decision (free text, ≤500 chars).
5. AI returns the consequence, metric changes and the next scenario.
6. 3 decisions per session → ending: epilogue, verdict and "what really happened".
7. Sessions are listed on the start page and resumable via `/s/:id`.

## Acceptance criteria

- Public URL works in an incognito window and on a phone.
- Known leaders (Tim Cook, Satya Nadella, Indra Nooyi, Jensen Huang, Elon Musk, Howard Schultz) → 2–3 real turning points with plausible years.
- Unknown / fictional name → clear refusal with a hint; a non-business figure (Napoleon) → refusal; ambiguous name → ask to clarify.
- The consequence depends on the decision text; off-topic or abusive input is rejected inside the story without consuming a round.
- Closing and reopening the tab keeps the session in the list and resumes it at the same step.
- Double click / network retry never creates a duplicate round (idempotent `requestId`).
- AI failure → clear message and "Try again", never a blank screen.
- Repository: README (technical decisions, AI usage, verification), `.env.example`, no secrets, green CI.

## Assumptions

- "A few rounds" = 3 decisions + ending (`max_rounds` stored per session).
- No login: anonymous owner via an httpOnly cookie; another device or cleared cookies loses the list.
- English only in v1 (the leader's name says nothing about the player's language).
- Free tiers only: Gemini (AI Studio) primary, Groq fallback, Neon, Vercel Hobby.
- Facts cannot be guaranteed by an LLM: we constrain (low temperature, confidence, refusals), measure (eval script) and show "what really happened".

## Out of scope for v1

Auth / accounts, streaming responses, multiple languages, payments, admin UI, analytics dashboards, mobile app, microservices, background job queues, Playwright e2e, 100% coverage.
