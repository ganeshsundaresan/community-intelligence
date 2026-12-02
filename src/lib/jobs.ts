import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { jobs } from "@/db/schema";

export type JobRow = typeof jobs.$inferSelect;

export type EnqueueOptions = {
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string;
};

/**
 * Enqueue a job. With a dedupeKey, an identical queued/running job is reused,
 * which prevents duplicate syncs/analyses/emails from rapid clicks or ticks.
 */
export async function enqueueJob(
  type: string,
  payload: Record<string, unknown>,
  options: EnqueueOptions = {},
): Promise<string> {
  const db = getDb();
  if (options.dedupeKey) {
    const existing = await db.execute(sql`
      SELECT id FROM jobs
      WHERE type = ${type}
        AND status IN ('queued', 'running')
        AND payload->>'dedupeKey' = ${options.dedupeKey}
      LIMIT 1
    `);
    if (existing.length > 0) return (existing[0] as { id: string }).id;
  }
  const inserted = await db
    .insert(jobs)
    .values({
      type,
      payload: {
        ...payload,
        ...(options.dedupeKey ? { dedupeKey: options.dedupeKey } : {}),
      },
      runAt: options.runAt ?? new Date(),
      maxAttempts: options.maxAttempts ?? 3,
    })
    .returning({ id: jobs.id });
  return inserted[0].id;
}

export async function claimJob(): Promise<JobRow | null> {
  const db = getDb();
  const rows = await db.execute(sql`
    WITH next AS (
      SELECT id FROM jobs
      WHERE status = 'queued' AND run_at <= now()
      ORDER BY run_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE jobs
    SET status = 'running', locked_at = now(), attempts = attempts + 1, updated_at = now()
    WHERE id IN (SELECT id FROM next)
    RETURNING id
  `);
  const first = rows[0] as { id: string } | undefined;
  if (!first) return null;
  const found = await db.select().from(jobs).where(eq(jobs.id, first.id)).limit(1);
  return found[0] ?? null;
}

async function finish(jobId: string, status: "done" | "failed" | "queued", error?: string, delayMs = 0) {
  const db = getDb();
  await db
    .update(jobs)
    .set({
      status,
      lastError: error?.slice(0, 1000) ?? null,
      lockedAt: null,
      updatedAt: new Date(),
      runAt: new Date(Date.now() + delayMs),
    })
    .where(eq(jobs.id, jobId));
}

export async function processJob(job: JobRow) {
  const payload = job.payload as Record<string, unknown>;
  try {
    switch (job.type) {
      case "sync_source": {
        const { processSource } = await import("./pipeline");
        await processSource(String(payload.sourceId));
        break;
      }
      case "analyse_discussion": {
        const { processDiscussion } = await import("./pipeline");
        await processDiscussion(String(payload.discussionId));
        break;
      }
      case "ingest_document": {
        const { processDocument } = await import("./pipeline");
        await processDocument(String(payload.documentId));
        break;
      }
      case "generate_report": {
        const { generateReport } = await import("./reports");
        await generateReport(String(payload.projectId), payload.type as "daily" | "weekly" | "monthly");
        break;
      }
      case "email_notification": {
        const { sendNotificationEmail } = await import("./email");
        await sendNotificationEmail(String(payload.notificationId));
        break;
      }
      case "cleanup": {
        const { cleanupExpiredData } = await import("./pipeline");
        await cleanupExpiredData();
        break;
      }
      default:
        throw new Error(`Unknown job type: ${job.type}`);
    }
    await finish(job.id, "done");
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown job error";
    console.error(`[jobs] ${job.type} failed (attempt ${job.attempts}/${job.maxAttempts}):`, message);
    if (job.attempts >= job.maxAttempts) {
      await finish(job.id, "failed", message);
    } else {
      const delay = Math.min(30 * 60_000, 30_000 * 2 ** job.attempts);
      await finish(job.id, "queued", message, delay);
    }
    return { ok: false, error: message };
  }
}

/** Enqueue due syncs, pending documents, scheduled reports, and daily cleanup. */
export async function scheduleWork() {
  const db = getDb();
  const dueSources = await db.execute(sql`
    SELECT s.id FROM sources s
    WHERE s.enabled = true
      AND s.status <> 'paused'
      AND (s.last_sync_at IS NULL OR s.last_sync_at < now() - (s.frequency_minutes || ' minutes')::interval)
    LIMIT 25
  `);
  for (const row of dueSources as unknown as { id: string }[]) {
    await enqueueJob("sync_source", { sourceId: row.id }, { dedupeKey: `sync:${row.id}` });
  }

  const pendingDocs = await db.execute(sql`
    SELECT id FROM knowledge_documents WHERE status = 'pending' LIMIT 25
  `);
  for (const row of pendingDocs as unknown as { id: string }[]) {
    await enqueueJob("ingest_document", { documentId: row.id }, { dedupeKey: `doc:${row.id}` });
  }

  const projects = await db.execute(sql`SELECT id FROM projects`);
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  for (const row of projects as unknown as { id: string }[]) {
    await enqueueJob(
      "generate_report",
      { projectId: row.id, type: "daily" },
      { dedupeKey: `report:${row.id}:daily:${day}` },
    );
    if (now.getUTCDay() === 1) {
      await enqueueJob(
        "generate_report",
        { projectId: row.id, type: "weekly" },
        { dedupeKey: `report:${row.id}:weekly:${day}` },
      );
    }
    if (now.getUTCDate() === 1) {
      await enqueueJob(
        "generate_report",
        { projectId: row.id, type: "monthly" },
        { dedupeKey: `report:${row.id}:monthly:${day}` },
      );
    }
  }

  await enqueueJob("cleanup", {}, { dedupeKey: `cleanup:${day}`, maxAttempts: 1 });
  return { scheduledSources: dueSources.length, scheduledDocs: pendingDocs.length, projects: projects.length };
}

/** Recover jobs left running by a crashed worker. */
export async function recoverStalledJobs() {
  await getDb().execute(sql`
    UPDATE jobs
    SET status = 'queued', locked_at = NULL, last_error = 'Recovered after stalled worker'
    WHERE status = 'running' AND locked_at < now() - interval '10 minutes'
  `);
}

export async function tick(options: { maxJobs?: number; schedule?: boolean } = {}) {
  await recoverStalledJobs();
  const maxJobs = options.maxJobs ?? 10;
  let processed = 0;
  const results: { type: string; ok: boolean; error?: string }[] = [];
  for (let i = 0; i < maxJobs; i++) {
    const job = await claimJob();
    if (!job) break;
    const result = await processJob(job);
    results.push({ type: job.type, ...result });
    processed++;
  }
  if (options.schedule !== false) await scheduleWork();
  return { processed, results };
}

export async function queueStats() {
  const db = getDb();
  const rows = await db.execute(sql`
    SELECT status, count(*)::int AS count FROM jobs GROUP BY status
  `);
  return rows as unknown as { status: string; count: number }[];
}
