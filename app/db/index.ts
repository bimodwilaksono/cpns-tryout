import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

export const DEFAULT_DATABASE_URL =
  "postgresql://tryout_cpns:tryout_cpns_dev_password@localhost:5432/tryout_cpns";

export function createDb(connectionString?: string): {
  db: AppDatabase;
  pool: Pool;
} {
  const pool = new Pool({
    connectionString:
      connectionString ?? process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

let singleton: { db: AppDatabase; pool: Pool } | null = null;

export function getDb(): AppDatabase {
  if (!singleton) {
    singleton = createDb();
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
