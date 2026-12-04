import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

const ping = vi.fn<() => Promise<number>>();
vi.mock("@/server/db/client", () => ({ pingDb: () => ping() }));

const envState: Record<string, string | undefined> = {};
vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/env")>();
  return { ...actual, getEnv: () => actual.parseEnv(envState) };
});

const { GET } = await import("@/app/api/health/route");
const { resetHealthCache } = await import("@/server/health");

describe("GET /api/health", () => {
  beforeEach(() => {
    for (const key of Object.keys(envState)) delete envState[key];
    ping.mockReset();
    resetHealthCache();
  });

  it("is ok when the DB answers and a provider is configured; never cacheable", async () => {
    Object.assign(envState, {
      DATABASE_URL: "postgres://u:p@localhost:5434/db",
      GROQ_API_KEY: "k",
    });
    ping.mockResolvedValue(3);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({
      status: "ok",
      db: { status: "ok", ms: 3 },
      llm: {
        facts: ["groq:openai/gpt-oss-120b"],
        story: ["groq:openai/gpt-oss-120b"],
      },
    });
    expect(JSON.stringify(body)).not.toContain("u:p@");
  });

  it("is degraded (503) when the DB fails", async () => {
    Object.assign(envState, {
      DATABASE_URL: "postgres://u:p@localhost:5434/db",
      GROQ_API_KEY: "k",
    });
    ping.mockRejectedValue(new Error("connection refused"));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      status: "degraded",
      db: { status: "error" },
    });
  });

  it("reports missing configuration without calling the DB", async () => {
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      db: { status: "not_configured" },
      llm: {
        facts: [],
        story: [],
        missingKeys: ["GOOGLE_GENERATIVE_AI_API_KEY", "GROQ_API_KEY"],
      },
    });
    expect(ping).not.toHaveBeenCalled();
  });

  it("memoizes the DB check so polling does not keep the database awake", async () => {
    Object.assign(envState, {
      DATABASE_URL: "postgres://u:p@localhost:5434/db",
      GROQ_API_KEY: "k",
    });
    ping.mockResolvedValue(3);
    await GET();
    await GET();
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it("returns a JSON error without variable details on invalid env", async () => {
    Object.assign(envState, { DATABASE_URL: "not a url" });
    const res = await GET();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatchObject({
      code: "MISCONFIGURED",
      retryable: false,
    });
    expect(JSON.stringify(body)).not.toContain("DATABASE_URL");
  });
});
