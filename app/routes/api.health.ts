import { sql } from "drizzle-orm";
import type { Route } from "./+types/api.health";
import { getDb } from "~/db";
import { privateJson } from "~/lib/http.server";

export async function loader({}: Route.LoaderArgs) {
  const timestamp = new Date().toISOString();
  try {
    await getDb().execute(sql`SELECT 1`);
    return privateJson({ status: "ok", db: "ok", timestamp }, { status: 200 });
  } catch {
    return privateJson(
      { status: "error", db: "unavailable", timestamp },
      { status: 503 }
    );
  }
}
