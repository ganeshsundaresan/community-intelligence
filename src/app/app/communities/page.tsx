import { AlertTriangle, Clock, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/actions";
import { ImportForm, SourceForm } from "@/components/forms";
import { Badge, Card, PageHeader, SourceIcon, StatusDot } from "@/components/ui";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getWorkspace } from "@/lib/auth";
import { discoverSources, getConnector } from "@/lib/connectors";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  connected: "Connected",
  needs_credentials: "Needs credentials",
  needs_approval: "Needs approval",
  error: "Error",
  paused: "Paused",
};

export default async function CommunitiesPage() {
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const rows = await getDb()
    .select()
    .from(sources)
    .where(eq(sources.projectId, project.id))
    .orderBy(sources.createdAt);

  const suggestions = discoverSources(project.industry);
  const availability = Object.fromEntries(
    ["rss", "reddit", "reddit_rss", "reddit_archive", "facebook"].map((type) => {
      const connector = getConnector(type);
      return [type, connector.availability()];
    }),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Collection"
        title="Community sources"
        description="Every source is an authorised integration with an honest health status. If a platform requires credentials or approval, it says so instead of pretending to collect."
        actions={
          <>
            <Badge tone="good">{rows.filter((s) => s.status === "connected").length} connected</Badge>
            <Badge tone={rows.some((s) => s.status === "error") ? "bad" : "neutral"}>
              {rows.filter((s) => s.status === "error").length} errors
            </Badge>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          {rows.length === 0 ? (
            <Card className="px-6 py-14 text-center">
              <p className="text-base font-medium text-mist-100">No sources connected</p>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-mist-500">
                Start with a public RSS feed or the Reddit public archive — no approval needed. The official Reddit API requires OAuth credentials and, for commercial use, Reddit&apos;s written permission.
              </p>
            </Card>
          ) : (
            rows.map((s) => {
              const connector = getConnector(s.type);
              return (
                <Card key={s.id} className="p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <SourceIcon type={s.type} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-medium text-mist-100">{s.name}</h3>
                        <Badge
                          tone={
                            s.status === "connected"
                              ? "good"
                              : s.status === "error"
                                ? "bad"
                                : s.status === "paused"
                                  ? "neutral"
                                  : "warn"
                          }
                        >
                          <StatusDot status={s.status} /> {STATUS_LABEL[s.status]}
                        </Badge>
                        {!s.enabled ? <Badge>Disabled</Badge> : null}
                      </div>

                      <p className="mt-1 break-all text-[11px] text-mist-600">
                        {typeof s.config.subreddit === "string" ? `r/${s.config.subreddit} · ` : ""}
                        {s.url ?? "Imported data"}
                      </p>

                      {s.statusDetail ? (
                        <p className="mt-2 rounded-lg border border-warn/15 bg-warn/[0.04] px-3 py-2 text-[11px] leading-relaxed text-warn/85">
                          {s.statusDetail}
                        </p>
                      ) : null}
                      {s.lastError ? (
                        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-bad">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {s.lastError}
                        </p>
                      ) : null}

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-600">
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> every {s.frequencyMinutes < 60 ? `${s.frequencyMinutes}m` : `${s.frequencyMinutes / 60}h`}</span>
                        <span>Last sync: {s.lastSyncAt ? relativeTime(s.lastSyncAt) : "never"}</span>
                        {s.keywords.length ? <span>Keywords: {s.keywords.join(", ")}</span> : <span>All content in source</span>}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.055] pt-3">
                        <ActionButton
                          endpoint={`/api/sources/${s.id}/sync`}
                          label="Sync now"
                          pendingLabel="Syncing…"
                          className="btn-secondary px-3 py-1.5 text-xs"
                          icon={<RefreshCw className="h-3.5 w-3.5" />}
                        />
                        <ActionButton
                          endpoint={`/api/sources/${s.id}`}
                          method="PATCH"
                          body={{ enabled: !s.enabled }}
                          label={s.enabled ? "Disable" : "Enable"}
                          pendingLabel="Updating…"
                          className="btn-ghost px-3 py-1.5 text-xs"
                        />
                        <ActionButton
                          endpoint={`/api/sources/${s.id}`}
                          method="DELETE"
                          label="Remove"
                          pendingLabel="Removing…"
                          className="btn-ghost px-3 py-1.5 text-xs hover:text-bad"
                          confirmText={`Remove ${s.name}? Collected discussions from this source will be deleted.`}
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                        />
                      </div>

                      <details className="mt-3">
                        <summary className="cursor-pointer text-[11px] text-mist-600 hover:text-mist-400">
                          <ShieldCheck className="mr-1 inline h-3 w-3" /> Compliance & collector details
                        </summary>
                        <p className="mt-2 text-[11px] leading-relaxed text-mist-500">{connector.compliance}</p>
                      </details>
                    </div>
                  </div>
                </Card>
              );
            })
          )}

          <Card className="p-5">
            <p className="label mb-1">Import discussions</p>
            <p className="mb-4 text-xs text-mist-500">
              Use this for platforms where you have lawful access, including Facebook exports and forums without feeds.
            </p>
            <ImportForm projectId={project.id} />
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-1">Add a source</p>
            <p className="mb-4 text-xs text-mist-500">
              Sources are validated before they can be enabled. Discovery suggestions reflect access that is actually available.
            </p>
            <SourceForm suggestions={suggestions} availability={availability} projectId={project.id} />
          </Card>

          <Card className="p-5">
            <p className="label mb-3">Platform status</p>
            <ul className="space-y-3 text-xs">
              <li className="flex items-start gap-2">
                <StatusDot status="connected" />
                <div><p className="font-medium text-mist-300">RSS / Atom</p><p className="text-mist-600">Available now. Public feeds only.</p></div>
              </li>
              <li className="flex items-start gap-2">
                <StatusDot status={availability.reddit?.available ? "connected" : "needs_credentials"} />
                <div><p className="font-medium text-mist-300">Reddit official API</p><p className="text-mist-600">{availability.reddit?.detail}</p></div>
              </li>
              <li className="flex items-start gap-2">
                <StatusDot status="needs_approval" />
                <div><p className="font-medium text-mist-300">Facebook</p><p className="text-mist-600">Meta-approved access only; use import otherwise. No group scraping.</p></div>
              </li>
              <li className="flex items-start gap-2">
                <StatusDot status="needs_approval" />
                <div><p className="font-medium text-mist-300">Generic forums</p><p className="text-mist-600">Use the forum&apos;s RSS feed or import an export.</p></div>
              </li>
            </ul>
            <Link href="/app/settings" className="btn-secondary mt-4 w-full text-xs">
              Retention & data settings
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
