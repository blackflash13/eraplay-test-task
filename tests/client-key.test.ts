import { describe, expect, it } from "vitest";
import { clientKey } from "@/server/http/client-key";

const request = (headers: Record<string, string>) =>
  new Request("http://localhost/api/sessions", { headers });

describe("clientKey", () => {
  it("hashes the client IP and never returns it in clear", () => {
    const key = clientKey(request({ "x-real-ip": "203.0.113.7" }));
    expect(key).toMatch(/^ip:[0-9a-f]{24}$/);
    expect(key).not.toContain("203.0.113.7");
  });

  it("falls back to the first x-forwarded-for entry, and is stable", () => {
    const a = clientKey(
      request({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }),
    );
    const b = clientKey(request({ "x-real-ip": "203.0.113.7" }));
    expect(a).toBe(b);
  });

  it("returns undefined without any IP header", () => {
    expect(clientKey(request({}))).toBeUndefined();
  });
});

describe("clientKey for IPv6 and secrets", () => {
  it("groups an IPv6 /64 into one key", () => {
    const a = clientKey(request({ "x-real-ip": "2001:db8:1:2::1" }));
    const b = clientKey(
      request({ "x-real-ip": "2001:0db8:0001:0002:ffff:1:2:3" }),
    );
    const c = clientKey(request({ "x-real-ip": "2001:db8:1:3::1" }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("uses an HMAC when a secret is set", () => {
    const plain = clientKey(request({ "x-real-ip": "203.0.113.7" }), "");
    const keyed = clientKey(request({ "x-real-ip": "203.0.113.7" }), "s3cret");
    expect(keyed).toMatch(/^ip:[0-9a-f]{24}$/);
    expect(keyed).not.toBe(plain);
  });
});
