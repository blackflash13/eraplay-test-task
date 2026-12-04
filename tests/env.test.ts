import { describe, expect, it } from "vitest";
import { parseEnv } from "@/env";

describe("parseEnv", () => {
  it("accepts an empty environment in iteration 1", () => {
    expect(parseEnv({}).NODE_ENV).toBe("development");
  });

  it("rejects a malformed DATABASE_URL without leaking the value", () => {
    const secret = "not a url with s3cr3t";
    expect(() => parseEnv({ DATABASE_URL: secret })).toThrow(/DATABASE_URL/);
    try {
      parseEnv({ DATABASE_URL: secret });
    } catch (error) {
      expect(String(error)).not.toContain("s3cr3t");
    }
  });
});
