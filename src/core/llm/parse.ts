import type { z } from "zod";

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/** Removes a surrounding ```json … ``` fence if present. */
function stripFence(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced?.[1] ?? text).trim();
}

/** Returns the first balanced {...} block, ignoring braces inside strings. */
export function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null; // unbalanced – most likely truncated output
}

/** Lenient JSON extraction from raw model text. */
export function parseJsonLoose(text: string): ParseResult<unknown> {
  const candidate = stripFence(text);
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    const block = extractFirstJsonObject(candidate);
    if (!block) return { ok: false, error: "No complete JSON object found" };
    try {
      return { ok: true, value: JSON.parse(block) };
    } catch (error) {
      return { ok: false, error: `Invalid JSON: ${(error as Error).message}` };
    }
  }
}

/** Parse + validate; on failure returns a compact, model-readable error list. */
export function parseStructured<T>(
  text: string,
  schema: z.ZodType<T>,
): ParseResult<T> {
  const json = parseJsonLoose(text);
  if (!json.ok) return json;
  const result = schema.safeParse(json.value);
  if (result.success) return { ok: true, value: result.data };
  const issues = result.error.issues
    .slice(0, 10)
    .map((issue) => `- ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
  return { ok: false, error: `Schema validation failed:\n${issues}` };
}
