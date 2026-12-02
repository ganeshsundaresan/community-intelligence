"use client";

import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SettingsForm({
  organisation,
  project,
  canManage,
}: {
  organisation: { id: string; name: string; notificationEmail: string | null; retentionDays: number };
  project: { id: string; name: string; industry: string; keywords: string[]; categories: string[] };
  canManage: boolean;
}) {
  const router = useRouter();
  const [orgName, setOrgName] = useState(organisation.name);
  const [email, setEmail] = useState(organisation.notificationEmail ?? "");
  const [retention, setRetention] = useState(String(organisation.retentionDays));
  const [projectName, setProjectName] = useState(project.name);
  const [industry, setIndustry] = useState(project.industry);
  const [keywords, setKeywords] = useState(project.keywords.join(", "));
  const [categories, setCategories] = useState(project.categories.join("\n"));
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organisationId: organisation.id,
          projectId: project.id,
          organisation: canManage
            ? {
                name: orgName,
                notificationEmail: email,
                retentionDays: Number(retention),
              }
            : undefined,
          project: {
            name: projectName,
            industry,
            keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
            categories: categories.split("\n").map((c) => c.trim()).filter(Boolean),
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not save settings");
      setMessage("Settings saved.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div>
        <p className="label mb-3">Workspace</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Workspace name</span>
            <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} disabled={!canManage} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Notification email</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alerts@yourbusiness.com"
              disabled={!canManage}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Data retention (days)</span>
            <input
              className="input"
              type="number"
              min={7}
              max={3650}
              value={retention}
              onChange={(e) => setRetention(e.target.value)}
              disabled={!canManage}
            />
          </label>
        </div>
        {!canManage ? <p className="mt-2 text-[11px] text-mist-600">Only owners and admins can change workspace settings.</p> : null}
      </div>

      <div className="border-t border-white/[0.06] pt-5">
        <p className="label mb-3">Project</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Project name</span>
            <input className="input" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Industry</span>
            <input className="input" value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="solar" />
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-xs text-mist-400">Monitored keywords (comma separated)</span>
          <input className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="solar, battery, inverter, SEG" />
        </label>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-xs text-mist-400">Classification categories (one per line)</span>
          <textarea className="input min-h-40 leading-relaxed" value={categories} onChange={(e) => setCategories(e.target.value)} />
        </label>
      </div>

      {error ? <p className="text-xs text-bad">{error}</p> : null}
      {message ? <p className="text-xs text-good">{message}</p> : null}

      <button className="btn-primary" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {loading ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
