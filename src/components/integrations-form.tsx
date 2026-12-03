"use client";

import { Loader2, Save, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { IntegrationDisplay } from "@/lib/runtime-config";

export function IntegrationsForm({
  settings,
  canManage,
  redirectUri,
}: {
  settings: IntegrationDisplay;
  canManage: boolean;
  redirectUri: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    aiProvider: settings.aiProvider,
    aiBaseUrl: settings.aiBaseUrl,
    aiApiKey: "",
    aiModel: settings.aiModel,
    aiEmbeddingModel: settings.aiEmbeddingModel,
    redditClientId: "",
    redditClientSecret: "",
    redditUserAgent: settings.redditUserAgent,
    redditApproved: settings.redditApproved,
    facebookApproved: settings.facebookApproved,
    smtpHost: settings.smtpHost,
    smtpPort: settings.smtpPort,
    smtpSecure: settings.smtpSecure,
    smtpUser: "",
    smtpPass: "",
    smtpFrom: settings.smtpFrom,
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const payload = {
        ...form,
        smtpPort: form.smtpPort ? Number(form.smtpPort) : undefined,
      };
      const res = await fetch("/api/integrations", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not save integrations");
      setMessage("Integration settings saved. New keys are active for the next request.");
      setForm((prev) => ({ ...prev, aiApiKey: "", redditClientId: "", redditClientSecret: "", smtpUser: "", smtpPass: "" }));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save integrations");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="flex gap-2.5 rounded-lg border border-warn/25 bg-warn/[0.06] px-3.5 py-3 text-[11px] leading-relaxed text-mist-600">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
        <p>
          These credentials are encrypted at rest and apply to this deployment. Only owners and admins can
          view or change this section. Environment variables still work as fallbacks.
        </p>
      </div>

      <div>
        <p className="label mb-3">AI provider</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Provider</span>
            <select className="input" value={form.aiProvider} onChange={(e) => update("aiProvider", e.target.value)} disabled={!canManage}>
              <option value="">Use server environment / offline engine</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
              <option value="xai">xAI Grok</option>
              <option value="ollama">Ollama (local free weights)</option>
              <option value="openrouter">OpenRouter</option>
              <option value="compatible">Any OpenAI-compatible endpoint</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">API key {settings.aiKeyMasked ? `(saved ${settings.aiKeyMasked})` : ""}</span>
            <input
              className="input"
              type="password"
              value={form.aiApiKey}
              onChange={(e) => update("aiApiKey", e.target.value)}
              placeholder={settings.aiKeyMasked ? "Leave blank to keep saved key" : "Paste API key"}
              disabled={!canManage}
              autoComplete="off"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Base URL (optional)</span>
            <input className="input" value={form.aiBaseUrl} onChange={(e) => update("aiBaseUrl", e.target.value)} placeholder="https://api.x.ai/v1" disabled={!canManage} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Chat model</span>
            <input className="input" value={form.aiModel} onChange={(e) => update("aiModel", e.target.value)} placeholder="gemini-2.5-flash" disabled={!canManage} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Embedding model</span>
            <input className="input" value={form.aiEmbeddingModel} onChange={(e) => update("aiEmbeddingModel", e.target.value)} placeholder="text-embedding-004" disabled={!canManage} />
          </label>
        </div>
      </div>

      <div className="border-t border-white/[0.06] pt-5">
        <p className="label mb-3">Reddit & Meta approvals</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Reddit client ID {settings.redditClientIdMasked ? `(saved ${settings.redditClientIdMasked})` : ""}</span>
            <input className="input" value={form.redditClientId} onChange={(e) => update("redditClientId", e.target.value)} placeholder={settings.redditClientIdMasked ? "Leave blank to keep saved ID" : "Reddit app client ID"} disabled={!canManage} autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Reddit client secret {settings.redditSecretSet ? "(saved)" : ""}</span>
            <input className="input" type="password" value={form.redditClientSecret} onChange={(e) => update("redditClientSecret", e.target.value)} placeholder={settings.redditSecretSet ? "Leave blank to keep saved secret" : "Reddit app secret"} disabled={!canManage} autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Reddit user agent</span>
            <input className="input" value={form.redditUserAgent} onChange={(e) => update("redditUserAgent", e.target.value)} placeholder="windows:app:v1 (by /u/you)" disabled={!canManage} />
          </label>
          <div className="space-y-2 pt-6 text-xs">
            <label className="flex items-start gap-2 text-mist-300">
              <input type="checkbox" className="mt-0.5 accent-signal-500" checked={form.redditApproved} onChange={(e) => update("redditApproved", e.target.checked)} disabled={!canManage} />
              <span>Reddit commercial approval granted (I have written approval)</span>
            </label>
            <label className="flex items-start gap-2 text-mist-300">
              <input type="checkbox" className="mt-0.5 accent-signal-500" checked={form.facebookApproved} onChange={(e) => update("facebookApproved", e.target.checked)} disabled={!canManage} />
              <span>Meta access approval recorded (imports still the supported collection path)</span>
            </label>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-white/[0.09] bg-white/[0.025] p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
            Reddit OAuth redirect URI
          </p>
          <code className="mt-1.5 block break-all rounded bg-ink-950/50 px-2 py-1.5 text-[11px] text-mist-300">
            {redirectUri}
          </code>
          <p className="mt-2 text-[11px] leading-relaxed text-mist-600">
            Put exactly this value in the Reddit app’s <strong>redirect uri</strong> field. Then save the
            client ID/secret above and authorize the account.{" "}
            <a
              href="https://github.com/ganeshsundaresan/community-intelligence/blob/master/docs/REDDIT_APPROVAL.md"
              target="_blank"
              rel="noopener noreferrer"
              className="text-signal-500 underline decoration-signal-500/30 underline-offset-2"
            >
              Reddit approval checklist
            </a>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {settings.redditAuthorized ? (
              <span className="badge border-good/25 bg-good/10 text-good">
                Connected{settings.redditUser ? ` as u/${settings.redditUser}` : ""}
              </span>
            ) : (
              <span className="badge border-warn/25 bg-warn/10 text-warn">Not authorized</span>
            )}
            {settings.redditSecretSet && canManage ? (
              <a href="/api/auth/reddit/start" className="btn-primary px-3 py-1.5 text-xs">
                {settings.redditAuthorized ? "Re-authorize Reddit" : "Connect Reddit"}
              </a>
            ) : (
              <span className="text-[10px] text-mist-600">Save client ID and secret first.</span>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-white/[0.06] pt-5">
        <p className="label mb-3">Email reports (SMTP)</p>
        <p className="mb-3 text-[11px] leading-relaxed text-mist-600">
          When configured, report notifications are emailed to the workspace notification address with the
          report PDF attached. In-app notifications work without SMTP.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">SMTP host</span>
            <input className="input" value={form.smtpHost} onChange={(e) => update("smtpHost", e.target.value)} placeholder="smtp.resend.com" disabled={!canManage} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">Port</span>
            <input className="input" value={form.smtpPort} onChange={(e) => update("smtpPort", e.target.value)} placeholder="587" disabled={!canManage} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">SMTP user {settings.smtpUserSet ? "(saved)" : ""}</span>
            <input className="input" value={form.smtpUser} onChange={(e) => update("smtpUser", e.target.value)} placeholder={settings.smtpUserSet ? "Leave blank to keep saved user" : "SMTP username"} disabled={!canManage} autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">SMTP password {settings.smtpPassSet ? "(saved)" : ""}</span>
            <input className="input" type="password" value={form.smtpPass} onChange={(e) => update("smtpPass", e.target.value)} placeholder={settings.smtpPassSet ? "Leave blank to keep saved password" : "SMTP password / API key"} disabled={!canManage} autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-500">From address</span>
            <input className="input" value={form.smtpFrom} onChange={(e) => update("smtpFrom", e.target.value)} placeholder="Community Intelligence <alerts@yourdomain.com>" disabled={!canManage} />
          </label>
          <label className="flex items-center gap-2 pt-6 text-xs text-mist-300">
            <input type="checkbox" className="accent-signal-500" checked={form.smtpSecure} onChange={(e) => update("smtpSecure", e.target.checked)} disabled={!canManage} />
            Use implicit TLS (usually port 465)
          </label>
        </div>
      </div>

      {error ? <p className="text-xs text-bad">{error}</p> : null}
      {message ? <p className="text-xs text-good">{message}</p> : null}

      <button className="btn-primary" disabled={loading || !canManage}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {loading ? "Saving…" : "Save API keys & approvals"}
      </button>
    </form>
  );
}
