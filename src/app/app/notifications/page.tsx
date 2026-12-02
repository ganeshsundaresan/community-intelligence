import { Bell, CheckCheck } from "lucide-react";
import { desc, eq } from "drizzle-orm";
import { ActionButton } from "@/components/actions";
import { Badge, Card, PageHeader } from "@/components/ui";
import { getDb } from "@/db";
import { notifications } from "@/db/schema";
import { getWorkspace } from "@/lib/auth";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const TYPE_TONE: Record<string, "violet" | "cyan" | "warn" | "bad" | "good" | "neutral"> = {
  opportunity: "violet",
  question: "cyan",
  competitor_negative: "bad",
  source_error: "warn",
  trend: "good",
  report: "good",
};

export default async function NotificationsPage() {
  const workspace = await getWorkspace();
  const rows = await getDb()
    .select()
    .from(notifications)
    .where(eq(notifications.organisationId, workspace.organisation.id))
    .orderBy(desc(notifications.createdAt))
    .limit(100);
  const unread = rows.filter((r) => !r.readAt);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Alerts"
        title="Notifications"
        description="High-intent opportunities, new questions and competitor complaints. Duplicate alerts are suppressed by a dedupe key."
        actions={
          <>
            <Badge tone={unread.length ? "violet" : "neutral"}>{unread.length} unread</Badge>
            <ActionButton
              endpoint="/api/notifications"
              method="PATCH"
              body={{ all: true }}
              label="Mark all read"
              pendingLabel="Saving…"
              className="btn-secondary px-3 py-2 text-xs"
              icon={<CheckCheck className="h-3.5 w-3.5" />}
            />
          </>
        }
      />

      {rows.length === 0 ? (
        <Card className="flex flex-col items-center px-6 py-16 text-center">
          <Bell className="mb-3 h-8 w-8 text-mist-600" />
          <p className="text-sm font-medium text-mist-200">No notifications yet</p>
          <p className="mt-1 max-w-sm text-xs text-mist-500">
            Alerts appear when AI finds a high-priority opportunity, a new question or a competitor complaint.
          </p>
        </Card>
      ) : (
        <div className="space-y-2">
          {rows.map((n) => (
            <Card key={n.id} className={`flex items-start gap-3 p-4 ${n.readAt ? "opacity-70" : ""}`}>
              <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-mist-700" : "bg-signal-400"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={TYPE_TONE[n.type] ?? "neutral"}>{n.type.replaceAll("_", " ")}</Badge>
                  <span className="text-[11px] text-mist-600">{relativeTime(n.createdAt)}</span>
                  {n.emailedAt ? <Badge tone="good">emailed</Badge> : null}
                </div>
                <p className="mt-1.5 text-sm font-medium leading-snug text-mist-100">{n.title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-mist-500">{n.body}</p>
                {n.link ? (
                  <a href={n.link} className="mt-1.5 inline-block text-[11px] text-signal-300 hover:text-signal-200">
                    Open →
                  </a>
                ) : null}
              </div>
              {!n.readAt ? (
                <ActionButton
                  endpoint="/api/notifications"
                  method="PATCH"
                  body={{ id: n.id }}
                  label="Mark read"
                  pendingLabel="…"
                  className="btn-ghost shrink-0 px-2 py-1 text-[11px]"
                />
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
