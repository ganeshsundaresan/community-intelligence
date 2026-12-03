import { createHash } from "node:crypto";
import type { Connector, ConnectorOutcome, ConnectorSource, NewComment, NewItem } from "./types";

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, embedded newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      // skip; handled by \n
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.length > 1 || row[0] !== "") rows.push(row);
  return rows;
}

function pick(row: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const found = Object.keys(row).find((k) => k.trim().toLowerCase() === key);
    if (found && row[found]) return row[found];
  }
  return "";
}

function toComments(value: unknown, itemIndex: number): NewComment[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return [];
    try {
      raw = JSON.parse(text);
    } catch {
      return [{ externalId: `import-c-${itemIndex}-0`, body: text.slice(0, 5000) }];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .map((entry, i): NewComment | null => {
      if (typeof entry === "string") {
        const body = entry.trim();
        return body
          ? { externalId: `import-c-${itemIndex}-${i}`, body: body.slice(0, 5000) }
          : null;
      }
      if (!entry || typeof entry !== "object") return null;
      const record = entry as Record<string, unknown>;
      const body = String(
        record.body ?? record.content ?? record.text ?? record.comment ?? "",
      ).trim();
      if (!body) return null;
      const dateRaw = record.publishedAt ?? record.published_at ?? record.date ?? record.created_at;
      const date = dateRaw ? new Date(String(dateRaw)) : null;
      return {
        externalId:
          String(record.externalId ?? record.external_id ?? record.id ?? `import-c-${itemIndex}-${i}`).slice(0, 512),
        body: body.slice(0, 5000),
        author: record.author ? String(record.author).slice(0, 200) : null,
        publishedAt: date && !Number.isNaN(date.getTime()) ? date : null,
      };
    })
    .filter((c): c is NewComment => c !== null);
}

function toItem(input: Record<string, unknown>, index: number): NewItem | null {
  const title = String(input.title ?? input.name ?? "").trim();
  const body = String(input.body ?? input.content ?? input.text ?? input.comment ?? "").trim();
  const url = String(input.url ?? input.link ?? input.permalink ?? "").trim();
  if (!title && !body) return null;
  const externalId =
    String(input.externalId ?? input.external_id ?? input.id ?? "").trim() ||
    createHash("sha256").update(`${url}|${title}|${body.slice(0, 120)}|${index}`).digest("hex");
  const publishedRaw = input.publishedAt ?? input.published_at ?? input.date ?? input.created_at;
  const published = publishedRaw ? new Date(String(publishedRaw)) : null;
  let safeUrl = url;
  if (!/^https?:\/\//i.test(safeUrl)) safeUrl = `https://imported.invalid/item/${index + 1}`;
  return {
    externalId: externalId.slice(0, 512),
    url: safeUrl,
    title: (title || body.slice(0, 120)).slice(0, 500),
    body: body.slice(0, 20_000),
    author: input.author ? String(input.author).slice(0, 200) : null,
    community: String(input.community ?? input.source ?? "Imported").slice(0, 200),
    publishedAt: published && !Number.isNaN(published.getTime()) ? published : null,
    comments: toComments(input.comments ?? input.comments_json, index),
    raw: { imported: true },
  };
}

export function parseImportText(text: string, format: "csv" | "json"): NewItem[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (format === "json" || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { items?: unknown }).items)
        ? ((parsed as { items: unknown[] }).items)
        : null;
    if (!arr) throw new Error("JSON import must be an array or { items: [...] }");
    return arr
      .slice(0, 500)
      .map((row, i) => (row && typeof row === "object" ? toItem(row as Record<string, unknown>, i) : null))
      .filter((x): x is NewItem => x !== null);
  }
  const rows = parseCsv(trimmed);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim());
  const out: NewItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const record: Record<string, string> = {};
    header.forEach((key, idx) => {
      record[key] = rows[i][idx] ?? "";
    });
    const item = toItem(
      {
        title: pick(record, ["title", "name", "subject"]),
        body: pick(record, ["body", "content", "text", "comment", "description"]),
        url: pick(record, ["url", "link", "permalink"]),
        author: pick(record, ["author", "username", "user"]),
        community: pick(record, ["community", "source", "subreddit", "forum"]),
        publishedAt: pick(record, ["publishedat", "published_at", "date", "created_at", "published"]),
        externalId: pick(record, ["externalid", "external_id", "id"]),
        comments: pick(record, ["comments", "comments_json"]),
      },
      i,
    );
    if (item) out.push(item);
  }
  return out.slice(0, 500);
}

export const importConnector: Connector = {
  type: "import",
  label: "CSV / JSON import",
  description: "Bring in discussions you have lawfully exported or collected yourself.",
  compliance:
    "You confirm you have the right to process the imported data. Imports are stored in your workspace only; the platform does not redistribute them.",
  availability() {
    return { available: true, status: "connected", detail: "Manual imports are always available." };
  },
  async fetch(source: ConnectorSource): Promise<ConnectorOutcome> {
    const items = Array.isArray(source.config.items) ? (source.config.items as NewItem[]) : [];
    if (items.length === 0) {
      return {
        status: "error",
        items: [],
        message: "This import source is empty. Upload a CSV or JSON file with discussions.",
        sourceStatus: "connected",
      };
    }
    return { status: "ok", items: items.slice(0, 500), sourceStatus: "connected" };
  },
};
