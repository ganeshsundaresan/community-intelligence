import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __ciSql?: ReturnType<typeof postgres>;
};

export function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and start Postgres.",
    );
  }
  if (!globalForDb.__ciSql) {
    globalForDb.__ciSql = postgres(url, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      idle_timeout: 20,
      connect_timeout: 15,
      onnotice: () => {},
    });
  }
  return drizzle(globalForDb.__ciSql, { schema });
}

export type Db = ReturnType<typeof getDb>;
export { schema };
