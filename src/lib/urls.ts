import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { HttpError } from "./http";

export const USER_AGENT =
  process.env.CRAWLER_USER_AGENT ??
  "CommunityIntelligenceBot/1.0 (authorised monitoring; contact: admin@localhost)";

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const lower = ip.toLowerCase();
  return (
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe8") ||
    lower.startsWith("fe9") ||
    lower.startsWith("fea") ||
    lower.startsWith("feb") ||
    lower.startsWith("::ffff:127.") ||
    lower.startsWith("::ffff:10.") ||
    lower.startsWith("::ffff:192.168.")
  );
}

/**
 * Rejects non-public URLs (SSRF protection) for user-supplied fetch targets.
 * Resolves DNS and refuses private/link-local/loopback addresses.
 */
export async function assertSafePublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "Invalid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new HttpError(400, "Only http and https URLs are supported");
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal"
  ) {
    throw new HttpError(400, "That host is not allowed");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new HttpError(400, "Private network addresses are not allowed");
    return url;
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new HttpError(400, "Could not resolve that host");
  }
  if (addresses.length === 0) throw new HttpError(400, "Could not resolve that host");
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new HttpError(400, "That host resolves to a private network address");
    }
  }
  return url;
}

/** Only allow http(s) links into the UI; prevents javascript:/data: URLs from feeds/imports. */
export function sanitizeHttpUrl(
  value: string | null | undefined,
  fallback: string | null = null,
): string | null {
  if (!value) return fallback;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
    /* invalid URL */
  }
  return fallback;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "*/*",
        ...(init.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}
