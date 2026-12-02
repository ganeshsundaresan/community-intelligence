export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL) return;
  const { refreshRuntimeConfig } = await import("./lib/runtime-config");
  await refreshRuntimeConfig();
  const { startInlineWorker } = await import("./lib/worker-runtime");
  startInlineWorker();
}
