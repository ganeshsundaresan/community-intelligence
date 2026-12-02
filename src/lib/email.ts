import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { notifications, organisations, projects } from "@/db/schema";

export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT);
}

/**
 * Sends one notification email if SMTP is configured and the organisation
 * has a notification address. In-app notifications always work without SMTP.
 */
export async function sendNotificationEmail(notificationId: string) {
  const db = getDb();
  const rows = await db
    .select({
      notification: notifications,
      orgEmail: organisations.notificationEmail,
      projectName: projects.name,
    })
    .from(notifications)
    .innerJoin(organisations, eq(organisations.id, notifications.organisationId))
    .leftJoin(projects, eq(projects.id, notifications.projectId))
    .where(eq(notifications.id, notificationId))
    .limit(1);
  const row = rows[0];
  if (!row) return { sent: false, reason: "Notification not found" };
  if (row.notification.emailedAt) return { sent: false, reason: "Already emailed" };
  if (!emailConfigured()) return { sent: false, reason: "SMTP is not configured" };
  const to = row.orgEmail;
  if (!to) return { sent: false, reason: "No notification email set for this workspace" };

  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  const baseUrl = process.env.APP_URL ?? "http://localhost:3000";
  await transport.sendMail({
    from: process.env.SMTP_FROM ?? "Community Intelligence <no-reply@localhost>",
    to,
    subject: `[${row.projectName ?? "Community Intelligence"}] ${row.notification.title}`,
    text: `${row.notification.body}\n\nOpen: ${baseUrl}${row.notification.link ?? "/app"}\n\nYou can change notification settings in your workspace settings.`,
  });
  await db
    .update(notifications)
    .set({ emailedAt: new Date() })
    .where(eq(notifications.id, notificationId));
  return { sent: true };
}
