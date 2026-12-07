import { createHash, createHmac } from "node:crypto";
import { isIPv6 } from "node:net";

function expandIPv6(ip: string): string[] {
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = ip.includes("::") && tail ? tail.split(":") : [];
  const fill = ip.includes("::")
    ? Array(Math.max(0, 8 - left.length - right.length)).fill("0")
    : [];
  return [...left, ...fill, ...right].map((part) =>
    part.toLowerCase().replace(/^0+(?=.)/, ""),
  );
}

export function clientAddress(request: Request): string | undefined {
  const ip =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!ip) return undefined;
  if (isIPv6(ip) && !ip.includes(".")) {
    return `${expandIPv6(ip).slice(0, 4).join(":")}::/64`;
  }
  return ip;
}

export function clientKey(
  request: Request,
  secret?: string,
): string | undefined {
  const address = clientAddress(request);
  if (!address) return undefined;
  const digest = secret
    ? createHmac("sha256", secret).update(address).digest("hex")
    : createHash("sha256").update(address).digest("hex");
  return `ip:${digest.slice(0, 24)}`;
}
