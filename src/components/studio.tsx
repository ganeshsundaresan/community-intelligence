"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export type StudioTarget = {
  id: string;
  kind: "question" | "discussion";
  label: string;
  answerable?: boolean;
};

const STYLES = [
  { value: "helpful", label: "Helpful educational" },
  { value: "technical", label: "Technical explanation" },
  { value: "short", label: "Short community reply" },
  { value: "detailed", label: "Detailed answer" },
  { value: "professional", label: "Professional business" },
];

export function StudioGenerator({ targets }: { targets: StudioTarget[] }) {
  const router = useRouter();
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [style, setStyle] = useState("helpful");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = targets.find((t) => t.id === target);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/responses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          selected.kind === "question"
            ? { questionId: selected.id, style }
            : { discussionId: selected.id, style },
        ),
      });
      const data = (await res.json()) as { error?: string; noReliableAnswer?: boolean };
      if (!res.ok) throw new Error(data.error ?? "Could not generate a draft");
      if (data.noReliableAnswer) {
        setError("No reliable knowledge-base answer exists for this thread. Add the relevant content before drafting.");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate a draft");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="label mb-1.5 block">Reply to</span>
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)} disabled={targets.length === 0}>
          {targets.length === 0 ? <option value="">No high-priority threads yet</option> : null}
          {targets.map((t) => (
            <option key={`${t.kind}-${t.id}`} value={t.id}>
              {t.kind === "question"
                ? t.answerable
                  ? "KB answer ready · "
                  : "Needs knowledge · "
                : "Opportunity · "}
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label mb-1.5 block">Response style</span>
        <select className="input" value={style} onChange={(e) => setStyle(e.target.value)}>
          {STYLES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="rounded-lg border border-warn/20 bg-warn/[0.05] px-3 py-2 text-[11px] leading-relaxed text-warn/90">{error}</p> : null}
      <button className="btn-primary w-full" disabled={loading || !selected}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {loading ? "Reading your knowledge base…" : "Generate draft"}
      </button>
      <p className="text-[11px] leading-relaxed text-mist-600">
        Drafts are saved for human review. Nothing is ever posted automatically, and replies never impersonate a customer.
      </p>
    </form>
  );
}
