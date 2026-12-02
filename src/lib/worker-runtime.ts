import { tick } from "./jobs";

/**
 * Optional in-process worker. Keeps a single-container deployment fully
 * functional: scheduled syncs, analysis, indexing, reports and emails run
 * without a separate worker service. Disable with INLINE_WORKER=false when
 * running the dedicated worker (src/worker.ts).
 */
export function startInlineWorker() {
  if (process.env.INLINE_WORKER === "false") return;
  if (!process.env.DATABASE_URL) return;
  const globalForWorker = globalThis as unknown as { __ciWorkerStarted?: boolean };
  if (globalForWorker.__ciWorkerStarted) return;
  globalForWorker.__ciWorkerStarted = true;

  const interval = Math.max(5_000, Number(process.env.INLINE_WORKER_INTERVAL_MS ?? 15_000));
  let busy = false;

  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await tick({ maxJobs: 5 });
    } catch (error) {
      console.error("[inline-worker] tick failed:", error instanceof Error ? error.message : error);
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(run, interval);
  timer.unref?.();
  setTimeout(run, 2_000).unref?.();
  console.log(`[inline-worker] started (every ${Math.round(interval / 1000)}s)`);
}
