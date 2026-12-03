"use client";

import { Check, Loader2, Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";

type Suggestion = {
  type: string;
  name: string;
  identifier: string;
  url?: string;
  rationale: string;
  status: string;
  statusDetail: string;
};

const TYPES = [
  { value: "rss", label: "RSS / Atom feed" },
  { value: "reddit_archive", label: "Reddit subreddit (public archive, no login)" },
  { value: "reddit", label: "Reddit topic / subreddit (official OAuth)" },
  { value: "facebook", label: "Facebook (approval required)" },
];

function isRedditType(type: string): boolean {
  return type === "reddit" || type === "reddit_archive";
}

export function SourceForm({
  suggestions,
  availability,
  projectId,
}: {
  suggestions: Suggestion[];
  availability: Record<string, { available: boolean; status: string; detail: string }>;
  projectId: string;
}) {
  const router = useRouter();
  const [type, setType] = useState("rss");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [subreddit, setSubreddit] = useState("");
  const [query, setQuery] = useState("");
  const [topicFeed, setTopicFeed] = useState("");
  const [keywords, setKeywords] = useState("");
  const [frequency, setFrequency] = useState("1");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedAvailability = availability[type] ?? availability.rss;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/sources", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          type,
          name:
            name ||
            (isRedditType(type)
              ? query || (subreddit ? `r/${subreddit}` : "")
              : url),
          url:
            isRedditType(type)
              ? subreddit
                ? `https://www.reddit.com/r/${subreddit.replace(/^r\//i, "")}/`
                : `https://www.reddit.com/search/?q=${encodeURIComponent(query)}`
              : url,
          config:
            isRedditType(type)
              ? {
                  subreddit: subreddit ? subreddit.replace(/^r\//i, "") : undefined,
                  query: query || undefined,
                }
              : {},
          keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
          frequencyMinutes: Number(frequency),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not add source");
      setSuccess("Source added. Monitoring will begin on the next scheduled tick.");
      setName("");
      setUrl("");
      setSubreddit("");
      setQuery("");
      setTopicFeed("");
      setKeywords("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add source");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label mb-1.5 block">Source type</span>
          <select
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label mb-1.5 block">Display name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Solar Power Portal" />
        </label>
      </div>

      {isRedditType(type) ? (
        <div className="space-y-3">
          <label className="block">
            <span className="label mb-1.5 block">
              Topic to search {type === "reddit_archive" ? "(or set a subreddit below)" : ""}
            </span>
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. skincare, perfume, cycling, home battery"
            />
            <span className="mt-1.5 block text-[10px] leading-relaxed text-mist-600">
              {type === "reddit_archive"
                ? "Leave the subreddit empty and the source finds relevant public subreddits for any topic, then filters their newest posts. Set a subreddit to monitor just that community."
                : "The source is named after this topic. Search covers all of Reddit unless you narrow it to a subreddit below."}
            </span>
          </label>
          <label className="block">
            <span className="label mb-1.5 block">Subreddit (optional)</span>
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2.5 text-sm text-mist-500">reddit.com/r/</span>
              <input
                className="input"
                value={subreddit}
                onChange={(e) => setSubreddit(e.target.value)}
                placeholder="solarUK"
              />
            </div>
            <span className="mt-1.5 block text-[10px] leading-relaxed text-mist-600">
              {type === "reddit_archive"
                ? "Fetches public posts and comments through a public archive — no Reddit login or OAuth app needed. Leave it empty to search across relevant subreddits. Reddit's terms still apply for commercial use."
                : "Fill either the topic or the subreddit. Official Reddit API requires OAuth credentials and recorded approval."}
            </span>
          </label>
          {type === "reddit" ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  setSubreddit("all");
                  setQuery("");
                  setName("Reddit /r/all");
                }}
              >
                Preset: /r/all
              </button>
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5 text-[11px]"
                onClick={() => {
                  setSubreddit("");
                  setQuery("");
                  setName("");
                }}
              >
                Preset: topic search
              </button>
            </div>
          ) : null}
        </div>
      ) : type === "rss" ? (
        <div className="space-y-3">
          <label className="block">
            <span className="label mb-1.5 block">Feed URL</span>
            <input
              className="input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/feed.xml"
              type="url"
              required
            />
          </label>
          <div className="rounded-lg border border-white/[0.09] bg-white/[0.025] p-3">
            <span className="label mb-1.5 block">Or generate a news feed for any topic</span>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className="input"
                value={topicFeed}
                onChange={(e) => setTopicFeed(e.target.value)}
                placeholder="e.g. home battery, skincare, cycling helmets"
              />
              <button
                type="button"
                className="btn-secondary shrink-0 px-3 py-2 text-xs"
                disabled={topicFeed.trim().length < 2}
                onClick={() => {
                  const topic = topicFeed.trim();
                  setUrl(
                    `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-GB&gl=GB&ceid=GB:en`,
                  );
                  if (!name) setName(topic);
                }}
              >
                Use topic feed
              </button>
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-mist-600">
              Creates a Google News RSS feed for that topic. Live news coverage, no Reddit credentials.
            </p>
          </div>
        </div>
      ) : (
        <label className="block">
          <span className="label mb-1.5 block">Feed URL</span>
          <input
            className="input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/feed.xml"
            type="url"
            required={type === "rss"}
          />
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label mb-1.5 block">Keywords (optional, comma separated)</span>
          <input className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="battery, inverter, SEG" />
        </label>
        <label className="block">
          <span className="label mb-1.5 block">Check every</span>
          <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="1">1 minute</option>
            <option value="5">5 minutes</option>
            <option value="15">15 minutes</option>
            <option value="60">1 hour</option>
            <option value="360">6 hours</option>
            <option value="1440">Daily</option>
          </select>
        </label>
      </div>

      {selectedAvailability ? (
        <div
          className={cn(
            "rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed",
            selectedAvailability.available
              ? "border-good/20 bg-good/[0.05] text-good/90"
              : "border-warn/20 bg-warn/[0.05] text-warn/90",
          )}
        >
          {selectedAvailability.detail}
        </div>
      ) : null}

      {error ? <p className="text-xs text-bad">{error}</p> : null}
      {success ? (
        <p className="flex items-center gap-1.5 text-xs text-good">
          <Check className="h-3.5 w-3.5" /> {success}
        </p>
      ) : null}

      <button type="submit" className="btn-primary w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
        {loading ? "Adding source…" : "Add source"}
      </button>

      {suggestions.length > 0 ? (
        <div className="border-t border-white/[0.06] pt-3">
          <p className="label mb-2">Suggested communities & feeds</p>
          <ul className="space-y-1.5">
            {suggestions.map((s) => (
              <li key={`${s.type}-${s.identifier}`}>
                <button
                  type="button"
                  className="flex w-full items-start justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-left transition hover:border-white/[0.14]"
                  onClick={() => {
                    setType(s.type);
                    setName(s.name);
                    if (isRedditType(s.type) || s.type === "reddit_rss") setSubreddit(s.identifier);
                    else setUrl(s.identifier);
                  }}
                >
                  <span>
                    <span className="block text-xs font-medium text-mist-200">{s.name}</span>
                    <span className="mt-0.5 block text-[11px] text-mist-600">{s.rationale}</span>
                  </span>
                  <span
                    className={cn(
                      "badge shrink-0",
                      s.status === "connected"
                        ? "border-good/25 bg-good/10 text-good"
                        : "border-warn/25 bg-warn/10 text-warn",
                    )}
                  >
                    {s.status === "connected" ? "ready" : "setup"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}

export function ImportForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [name, setName] = useState("Imported discussions");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, format, name, text }),
      });
      const data = (await res.json()) as { error?: string; imported?: number };
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      setMessage(`${data.imported ?? 0} discussions queued for analysis.`);
      setText("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label mb-1.5 block">Format</span>
          <select className="input" value={format} onChange={(e) => setFormat(e.target.value as "csv" | "json")}>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </label>
        <label className="block">
          <span className="label mb-1.5 block">Source name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className="label mb-1.5 block">Or choose a file (e.g. the scraper&apos;s reddit.json)</span>
        <input
          type="file"
          accept=".json,.csv,application/json,text/csv"
          className="input cursor-pointer text-xs file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-mist-200"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setText(await file.text());
            if (/\.json$/i.test(file.name)) setFormat("json");
            if (/\.csv$/i.test(file.name)) setFormat("csv");
            if (!name || name === "Imported discussions") {
              setName(file.name.replace(/\.(json|csv)$/i, ""));
            }
          }}
        />
      </label>
      <label className="block">
        <span className="label mb-1.5 block">
          Paste {format === "csv" ? "CSV with a title column (url, body, author, community, date optional)" : "JSON array or { items: [...] }"}
        </span>
        <textarea
          className="input min-h-36 font-mono text-xs leading-relaxed"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            format === "csv"
              ? "title,body,url,author,community,date\n\"Battery advice?\",\"Which battery suits a 4-bed?\",https://example.com/thread,..."
              : '[{"title":"Battery advice?","body":"Which battery suits a 4-bed house?","url":"https://example.com/thread"}]'
          }
          required
        />
      </label>
      <p className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-[11px] leading-relaxed text-mist-500">
        Only import data you are permitted to process. The platform will not redistribute it and applies your workspace retention policy.
      </p>
      {error ? <p className="text-xs text-bad">{error}</p> : null}
      {message ? <p className="text-xs text-good">{message}</p> : null}
      <button className="btn-secondary w-full" disabled={loading || !text.trim()}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {loading ? "Importing…" : "Import discussions"}
      </button>
    </form>
  );
}

export function CompetitorForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState("");
  const [website, setWebsite] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
          const res = await fetch("/api/competitors", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              projectId,
              name,
              aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean),
              website,
            }),
          });
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error ?? "Could not add competitor");
          setName("");
          setAliases("");
          setWebsite("");
          router.refresh();
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not add competitor");
        } finally {
          setLoading(false);
        }
      }}
    >
      <label className="block">
        <span className="label mb-1.5 block">Competitor name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="GivEnergy" required />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label mb-1.5 block">Aliases / products</span>
          <input className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="All in One, AIO" />
        </label>
        <label className="block">
          <span className="label mb-1.5 block">Website (optional)</span>
          <input className="input" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" />
        </label>
      </div>
      {error ? <p className="text-xs text-bad">{error}</p> : null}
      <button className="btn-primary w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Track competitor
      </button>
      <p className="text-[11px] leading-relaxed text-mist-600">
        Mention sentiment reflects what community members wrote. The platform does not infer competitor performance or make claims beyond the observed text.
      </p>
    </form>
  );
}
