import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { notifications, organisations, projects, reports } from "@/db/schema";
import { getIntegrations } from "./runtime-config";

export function emailConfigured(): boolean {
  const smtp = getIntegrations().smtp;
  return Boolean((smtp.host || process.env.SMTP_HOST) && (smtp.port || process.env.SMTP_PORT));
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
  const smtp = getIntegrations().smtp;
  const transport = nodemailer.createTransport({
    host: smtp.host || process.env.SMTP_HOST,
    port: Number(smtp.port || process.env.SMTP_PORT),
    secure: smtp.secure ?? process.env.SMTP_SECURE === "true",
    auth: smtp.user || process.env.SMTP_USER
      ? { user: smtp.user || process.env.SMTP_USER, pass: smtp.pass || process.env.SMTP_PASS }
      : undefined,
  });
  const baseUrl = process.env.APP_URL ?? "http://localhost:3000";

  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  if (row.notification.type === "report" && row.notification.link) {
    try {
      const reportId = new URL(row.notification.link, baseUrl).searchParams.get("id");
      if (reportId) {
        const reportRows = await db
          .select()
          .from(reports)
          .where(eq(reports.id, reportId))
          .limit(1);
        const report = reportRows[0];
        if (report) {
          const { reportToPdf } = await import("./reports");
          const pdf = await reportToPdf({
            title: `Community Intelligence — ${report.type} report`,
            summary: report.summary,
            content: report.content as unknown as Parameters<typeof reportToPdf>[0]["content"],
          });
          attachments.push({
            filename: `${report.type}-report-${report.createdAt.toISOString().slice(0, 10)}.pdf`,
            content: Buffer.from(pdf),
            contentType: "application/pdf",
          });
        }
      }
    } catch (error) {
      console.warn("[email] could not attach report PDF:", error);
    }
  }

  await transport.sendMail({
    from: smtp.from || process.env.SMTP_FROM || "Community Intelligence <no-reply@localhost>",
    to,
    subject: `[${row.projectName ?? "Community Intelligence"}] ${row.notification.title}`,
    text: `${row.notification.body}\n\nOpen: ${baseUrl}${row.notification.link ?? "/app"}\n\nYou can change notification settings in your workspace settings.`,
    attachments,
  });
  await db
    .update(notifications)
    .set({ emailedAt: new Date() })
    .where(eq(notifications.id, notificationId));
  return { sent: true };
}
