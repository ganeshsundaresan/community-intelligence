"use client";

import { FileUp, Globe, Loader2, PenLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

const TABS = [
  { id: "url", label: "Website URL", icon: Globe },
  { id: "file", label: "Upload file", icon: FileUp },
  { id: "manual", label: "Write manually", icon: PenLine },
] as const;

export function KnowledgeForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("url");
  const [url, setUrl] = useState("");
  const [sitemap, setSitemap] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function submitUrl(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, sourceType: "url", url, sitemap }),
      });
      const data = (await res.json()) as { error?: string; documents?: number };
      if (!res.ok) throw new Error(data.error ?? "Could not ingest that URL");
      setMessage(`${data.documents ?? 1} document(s) queued. Indexing runs in the background.`);
      setUrl("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not ingest that URL");
    } finally {
      setLoading(false);
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, sourceType: "manual", title, content }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not save that content");
      setMessage("Content saved. Indexing runs in the background.");
      setTitle("");
      setContent("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that content");
    } finally {
      setLoading(false);
    }
  }

  async function submitFile(e: React.FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("projectId", projectId);
      const res = await fetch("/api/knowledge/upload", { method: "POST", body: formData });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      setMessage("Document uploaded. Text extraction and indexing are queued.");
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="mb-4 flex gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] transition ${
                tab === t.id ? "bg-white/[0.07] text-mist-100" : "text-mist-500 hover:text-mist-300"
              }`}
            >
              <Icon className="h-3 w-3" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === "url" ? (
        <form onSubmit={submitUrl} className="space-y-3">
          <label className="block">
            <span className="label mb-1.5 block">Public page URL</span>
            <input
              className="input"
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://yourbusiness.com/solar-guide"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-mist-400">
            <input type="checkbox" checked={sitemap} onChange={(e) => setSitemap(e.target.checked)} className="accent-signal-500" />
            This is a sitemap — ingest up to 10 pages
          </label>
          <p className="text-[11px] leading-relaxed text-mist-600">
            Only fetch pages you own or are authorised to index. robots.txt is respected and the page is attributed when quoted.
          </p>
          <button className="btn-primary w-full" disabled={loading || !url}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            {loading ? "Fetching…" : "Add page"}
          </button>
        </form>
      ) : null}

      {tab === "file" ? (
        <form onSubmit={submitFile} className="space-y-3">
          <label className="block">
            <span className="label mb-1.5 block">PDF, DOCX, TXT or Markdown (max 10 MB)</span>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              required
              className="input file:mr-3 file:rounded-md file:border-0 file:bg-white/10 file:px-2 file:py-1 file:text-xs file:text-mist-200"
            />
          </label>
          <p className="text-[11px] leading-relaxed text-mist-600">
            Text is extracted and stored in the database for retrieval. Original binaries are not retained.
          </p>
          <button className="btn-primary w-full" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
            {loading ? "Uploading…" : "Upload document"}
          </button>
        </form>
      ) : null}

      {tab === "manual" ? (
        <form onSubmit={submitManual} className="space-y-3">
          <label className="block">
            <span className="label mb-1.5 block">Title</span>
            <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Battery warranty terms" />
          </label>
          <label className="block">
            <span className="label mb-1.5 block">Content</span>
            <textarea
              className="input min-h-40 leading-relaxed"
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste FAQs, service details, policies or technical notes…"
            />
          </label>
          <button className="btn-primary w-full" disabled={loading || !title.trim() || !content.trim()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
            {loading ? "Saving…" : "Save knowledge"}
          </button>
        </form>
      ) : null}

      {error ? <p className="mt-3 text-xs text-bad">{error}</p> : null}
      {message ? <p className="mt-3 text-xs text-good">{message}</p> : null}
    </div>
  );
}
