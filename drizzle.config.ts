import { defineConfig } from "drizzle-kit";

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local (CI or env provided by the shell) – rely on process.env.
}

// Migrations must use the direct (non-pooled) URL: Neon's PgBouncer runs in transaction mode.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: url ?? "" },
  verbose: true,
});
