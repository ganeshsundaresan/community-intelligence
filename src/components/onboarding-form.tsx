"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function OnboardingForm({ defaultName }: { defaultName: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form.entries())),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not create workspace");
      router.push("/app");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create workspace");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Workspace name</span>
        <input name="organisationName" className="input" required defaultValue={defaultName} placeholder="Acme Solar" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Project name</span>
        <input name="projectName" className="input" required defaultValue="UK solar market" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Industry or topic</span>
        <input name="industry" className="input" defaultValue="solar" placeholder="solar, skincare, SaaS, cycling…" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Keywords to monitor (optional)</span>
        <input name="keywords" className="input" placeholder="battery, inverter, quote, warranty" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">
          Categories to classify (optional, comma separated)
        </span>
        <input name="categories" className="input" placeholder="Pricing, Product questions, Complaints" />
      </label>
      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-[11px] leading-relaxed text-mist-500">
        Solar projects start with 18 UK-specific categories. Leave these blank for another topic and the AI
        will classify freely — you can edit everything in Settings later.
      </div>
      {error ? <p className="rounded-lg border border-bad/20 bg-bad/[0.06] px-3 py-2 text-xs text-bad">{error}</p> : null}
      <button className="btn-primary w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {loading ? "Creating…" : "Create workspace"} {!loading ? <ArrowRight className="h-4 w-4" /> : null}
      </button>
    </form>
  );
}
