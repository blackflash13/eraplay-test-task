import { connection } from "next/server";

export async function GET() {
  // Opt out of prerendering (Cache Components): health must be evaluated per request.
  await connection();
  return Response.json(
    { status: "ok", time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
