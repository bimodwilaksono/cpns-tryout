import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

export const DEFAULT_DATABASE_URL =
  "postgresql://tryout_cpns:tryout_cpns_dev_password@localhost:5432/tryout_cpns";

export const DEFAULT_TEST_DATABASE_URL =
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

export function resolveDatabaseUrl(connectionString?: string): string {
  if (connectionString) return connectionString;
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (process.env.NODE_ENV === "test" || process.env.VITEST === "true") {
    return process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  }
  return DEFAULT_DATABASE_URL;
}

export function createDb(connectionString?: string): {
  db: AppDatabase;
  pool: Pool;
} {
  const pool = new Pool({
    connectionString: resolveDatabaseUrl(connectionString),
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

let singleton: {
  db: AppDatabase;
  pool: Pool;
  connectionString: string;
} | null = null;

export function getDb(): AppDatabase {
  const targetUrl = resolveDatabaseUrl();
  if (!singleton || singleton.connectionString !== targetUrl) {
    if (singleton) {
      void singleton.pool.end().catch(() => {});
    }
    singleton = { ...createDb(targetUrl), connectionString: targetUrl };
  }
  return singleton.db;
}

export const db: AppDatabase = getDb();

export async function closeDb(): Promise<void> {
  if (singleton) {
    const { pool } = singleton;
    singleton = null;
    await pool.end();
  }
}
