import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}

const folder = join(process.cwd(), "drizzle");
if (!existsSync(folder)) {
  console.error("[migrate] drizzle migrations folder not found");
  process.exit(1);
}

const sql = postgres(url, { max: 1, connect_timeout: 30 });
try {
  await sql`CREATE TABLE IF NOT EXISTS app_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;

  const files = readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const applied = await sql`SELECT 1 FROM app_migrations WHERE filename = ${file} LIMIT 1`;
    if (applied.length > 0) continue;
    const content = readFileSync(join(folder, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(content);
      await tx`INSERT INTO app_migrations (filename) VALUES (${file})`;
    });
    console.log(`[migrate] applied ${file}`);
  }
  console.log("[migrate] database is up to date");
} catch (error) {
  console.error("[migrate] failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
