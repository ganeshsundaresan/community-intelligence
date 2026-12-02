import { tick } from "./lib/jobs";

/**
 * Dedicated worker process for scaled deployments:
 *   npm run worker
 * Set INLINE_WORKER=false on the web app when running this.
 */
try {
  process.loadEnvFile?.(".env");
} catch {
  /* .env is optional in production */
}

const { refreshRuntimeConfig } = await import("./lib/runtime-config");
await refreshRuntimeConfig();

let running = true;

async function loop() {
  console.log("[worker] started");
  while (running) {
    try {
      const result = await tick({ maxJobs: 10 });
      if (result.processed > 0) {
        console.log(`[worker] processed ${result.processed} job(s)`);
      }
    } catch (error) {
      console.error("[worker] tick failed:", error instanceof Error ? error.message : error);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  console.log("[worker] stopped");
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    running = false;
  });
}

loop().catch((error) => {
  console.error("[worker] fatal:", error);
  process.exit(1);
});
