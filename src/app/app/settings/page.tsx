import { Bot, Database, Mail, Radio, ShieldCheck } from "lucide-react";
import { IntegrationsForm } from "@/components/integrations-form";
import { SettingsForm } from "@/components/settings-form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { aiConfigured, aiEngineName, aiModelName } from "@/lib/ai";
import { getWorkspace } from "@/lib/auth";
import { redditCredentials } from "@/lib/connectors/reddit";
import { emailConfigured } from "@/lib/email";
import { integrationDisplay, refreshRuntimeConfig } from "@/lib/runtime-config";
import { redditRedirectUri } from "@/lib/reddit-auth";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ reddit?: string; reason?: string; user?: string }>;
}) {
  const params = await searchParams;
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const canManage = ["owner", "admin"].includes(workspace.organisation.role);
  await refreshRuntimeConfig();
  const integrations = await integrationDisplay();
  const reddit = redditCredentials();
  const smtp = emailConfigured();

  const checks = [
    {
      label: "AI analysis",
      icon: Bot,
      ok: aiConfigured(),
      detail: aiConfigured()
        ? `Connected · ${aiModelName()}`
        : "No API key. The deterministic offline engine is active and every output is labelled.",
      action: "Set AI_API_KEY (or OPENAI_API_KEY) to enable LLM analysis.",
    },
    {
      label: "Reddit",
      icon: Radio,
      ok: reddit.configured && reddit.approved,
      detail: reddit.configured
        ? reddit.approved
          ? "Credentials saved and approval recorded."
          : "Credentials saved; approval not recorded yet."
        : "No Reddit credentials saved — Reddit sources stay needs_credentials.",
      action:
        "Add the client ID/secret in API keys & platform approvals below. Reddit now requires manual Data Access approval; self-service app creation is closed.",
    },
    {
      label: "Email notifications",
      icon: Mail,
      ok: smtp,
      detail: smtp ? "SMTP configured." : "No SMTP. Alerts remain in-app only.",
      action: "Set SMTP_HOST, SMTP_PORT, SMTP_FROM (and SMTP_USER/PASS if required).",
    },
    {
      label: "Database",
      icon: Database,
      ok: true,
      detail: "Postgres with pgvector.",
      action: "",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Workspace, project and integration configuration. Secrets are encrypted at rest and never shown again after saving."
        actions={<Badge tone="violet"><ShieldCheck className="h-3 w-3" /> {workspace.organisation.role}</Badge>}
      />

      {params.reddit === "connected" ? (
        <Card className="flex flex-wrap items-center gap-2 border-good/25 bg-good/[0.05] p-4 text-sm text-mist-300">
          <Badge tone="good">Reddit connected</Badge>
          {params.user ? <span>Authorized as u/{params.user}.</span> : <span>Account authorized.</span>}
          <span className="text-xs text-mist-500">Add a Reddit source by topic in Communities.</span>
        </Card>
      ) : null}
      {params.reddit === "error" ? (
        <Card className="flex flex-wrap items-center gap-2 border-bad/25 bg-bad/[0.05] p-4 text-sm text-mist-300">
          <Badge tone="bad">Reddit connection failed</Badge>
          <span>{params.reason ?? "Reddit authorization was cancelled or rejected."}</span>
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 sm:p-6 xl:col-span-2">
          <SettingsForm
            organisation={{
              id: workspace.organisation.id,
              name: workspace.organisation.name,
              notificationEmail: workspace.organisation.notificationEmail,
              retentionDays: workspace.organisation.retentionDays,
            }}
            project={{
              id: project.id,
              name: project.name,
              industry: project.industry,
              keywords: project.keywords,
              categories: project.categories,
            }}
            canManage={canManage}
          />
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-3">Integration readiness</p>
            <ul className="space-y-3.5">
              {checks.map((c) => {
                const Icon = c.icon;
                return (
                  <li key={c.label} className="flex gap-2.5">
                    <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${c.ok ? "border-good/25 bg-good/10 text-good" : "border-warn/25 bg-warn/10 text-warn"}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="flex items-center gap-2 text-xs font-medium text-mist-200">
                        {c.label}
                        <span className={`h-1.5 w-1.5 rounded-full ${c.ok ? "bg-good" : "bg-warn"}`} />
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-mist-500">{c.detail}</p>
                      {!c.ok && c.action ? <p className="mt-1 text-[10px] leading-relaxed text-mist-600">{c.action}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card className="p-5">
            <p className="label mb-2">Engine mode</p>
            <p className="text-sm text-mist-200">{aiEngineName() === "openai" ? `LLM · ${aiModelName()}` : "Offline deterministic"}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-500">
              {aiEngineName() === "openai"
                ? "Discussions are analysed with your configured provider; knowledge-base retrieval uses embeddings. Human review remains mandatory."
                : "The platform still runs end-to-end: keyword/regex analysis and hash embeddings power a clearly-labelled demo mode. Add a key to switch engines without changing data."}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {["OpenAI", "xAI Grok", "Google Gemini", "Ollama (local)", "OpenRouter", "Compatible"].map((p) => (
                <Badge key={p}>{p}</Badge>
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-mist-600">
              Configure with AI_PROVIDER plus the provider key (GEMINI_API_KEY, XAI_API_KEY, AI_API_KEY, OPENROUTER_API_KEY) and optional AI_MODEL.
            </p>
          </Card>

          <Card className="p-5">
            <p className="label mb-2">Data rights</p>
            <p className="text-[11px] leading-relaxed text-mist-500">
              Retention cleanup runs daily and removes discussions older than the workspace limit. Source deletion removes its discussions. Collected content is never used to train models or resold.
            </p>
          </Card>
        </div>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label">Manual configuration</p>
            <h2 className="mt-1 font-display text-2xl text-mist-100">API keys & platform approvals</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-mist-500">
              Paste provider keys and platform credentials directly here, and record approvals you have
              obtained. Secrets are encrypted at rest.
            </p>
          </div>
          <Badge tone={canManage ? "good" : "neutral"}>{canManage ? "Owner/admin" : "Read only"}</Badge>
        </div>
        <IntegrationsForm
          settings={integrations}
          canManage={canManage}
          redirectUri={redditRedirectUri()}
        />
      </Card>
    </div>
  );
}
