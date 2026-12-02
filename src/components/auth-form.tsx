"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const payload = Object.fromEntries(form.entries());
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Something went wrong");
      router.push("/app");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      {mode === "signup" ? (
        <label className="block">
          <span className="mb-1.5 block text-xs text-mist-400">Your name</span>
          <input name="name" className="input" required autoComplete="name" placeholder="Alex Morgan" />
        </label>
      ) : null}

      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Work email</span>
        <input name="email" type="email" className="input" required autoComplete="email" placeholder="you@company.com" />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-xs text-mist-400">Password</span>
        <input
          name="password"
          type="password"
          className="input"
          required
          minLength={8}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder="At least 8 characters"
        />
      </label>

      {mode === "signup" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs text-mist-400">Workspace name</span>
              <input name="organisationName" className="input" required placeholder="Acme Solar" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs text-mist-400">First project</span>
              <input name="projectName" className="input" placeholder="UK solar market" />
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Industry or topic</span>
            <input name="industry" className="input" defaultValue="solar" placeholder="solar, skincare, SaaS, cycling…" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">
              Categories to classify (optional, comma separated)
            </span>
            <input
              name="categories"
              className="input"
              placeholder="Home battery storage, Installer recommendations, Pricing"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-mist-400">Keywords to monitor (optional)</span>
            <input name="keywords" className="input" placeholder="battery, inverter, quote, warranty" />
          </label>
        </>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-bad/20 bg-bad/[0.06] px-3 py-2 text-xs text-bad">{error}</p>
      ) : null}

      <button className="btn-primary w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {loading ? "Working…" : mode === "signup" ? "Create workspace" : "Sign in"}
        {!loading ? <ArrowRight className="h-4 w-4" /> : null}
      </button>

      <p className="text-center text-xs text-mist-600">
        {mode === "signup" ? (
          <>Already have an account? <Link href="/login" className="text-signal-300 hover:text-signal-200">Sign in</Link></>
        ) : (
          <>New here? <Link href="/signup" className="text-signal-300 hover:text-signal-200">Create a workspace</Link></>
        )}
      </p>
    </form>
  );
}
