"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export function ActionButton({
  endpoint,
  method = "POST",
  body,
  label,
  pendingLabel = "Working…",
  className = "btn-secondary",
  confirmText,
  icon,
}: {
  endpoint: string;
  method?: "POST" | "PATCH" | "DELETE";
  body?: unknown;
  label: ReactNode;
  pendingLabel?: string;
  className?: string;
  confirmText?: string;
  icon?: ReactNode;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (confirmText && !window.confirm(confirmText)) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={run} disabled={loading} className={className}>
        {icon}
        {loading ? pendingLabel : label}
      </button>
      {error ? <span className="max-w-xs text-[11px] leading-snug text-bad">{error}</span> : null}
    </span>
  );
}

export function StatusSelect({
  endpoint,
  value,
  options,
  className,
}: {
  endpoint: string;
  value: string;
  options: { value: string; label: string }[];
  className?: string;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [busy, setBusy] = useState(false);

  return (
    <select
      aria-label="Change status"
      className={cn("rounded-lg border border-white/10 bg-ink-950/70 px-2 py-1 text-xs text-mist-300 outline-none", className)}
      value={current}
      disabled={busy}
      onChange={async (e) => {
        const next = e.target.value;
        setCurrent(next);
        setBusy(true);
        await fetch(endpoint, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: next }),
        }).catch(() => {});
        setBusy(false);
        router.refresh();
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary px-3 py-1.5 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export function DemoSeedButton({ projectId, className }: { projectId: string; className?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-center gap-2">
      <button
        type="button"
        className={className ?? "btn-primary"}
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            const res = await fetch("/api/demo/seed", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ projectId }),
            });
            const data = (await res.json()) as { error?: string };
            if (!res.ok) throw new Error(data.error ?? "Could not load sample data");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not load sample data");
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? "Preparing sample workspace…" : "Load labelled demo data"}
      </button>
      {error ? <span className="text-xs text-bad">{error}</span> : null}
    </span>
  );
}
