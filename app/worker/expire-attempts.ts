import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../db";
import { sweepExpiredAttempts } from "../services/attempts.server";

const DEFAULT_SWEEP_INTERVAL_MS = 30_000;

function log(
  level: "info" | "error",
  event: string,
  meta: Record<string, unknown> = {}
) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    worker: "expire-attempts",
    event,
    ...meta,
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export async function runExpireWorker(options?: {
  once?: boolean;
  intervalMs?: number;
}): Promise<void> {
  const once = options?.once ?? process.argv.includes("--once");
  const intervalMs =
    options?.intervalMs ??
    (Number(process.env.SWEEP_INTERVAL_MS) || DEFAULT_SWEEP_INTERVAL_MS);

  const { db, pool } = createDb();
  let shuttingDown = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    log("info", "shutdown_initiated", { signal });
    try {
      await pool.end();
      log("info", "shutdown_complete", { signal });
    } catch (err) {
      log("error", "shutdown_error", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  const runSweep = async () => {
    try {
      const finalized = await sweepExpiredAttempts(db);
      log("info", "sweep_complete", { finalized });
    } catch (err) {
      log("error", "sweep_error", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  log("info", "worker_started", { once, intervalMs });

  if (once) {
    await runSweep();
    await pool.end();
    log("info", "worker_once_complete");
    return;
  }

  const loop = async () => {
    if (shuttingDown) return;
    await runSweep();
    if (!shuttingDown) {
      timer = setTimeout(() => {
        void loop();
      }, intervalMs);
    }
  };

  await loop();
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runExpireWorker().catch((err) => {
    log("error", "worker_fatal", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
