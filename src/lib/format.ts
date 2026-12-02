export function relativeTime(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  const diff = Date.now() - date.getTime();
  const future = diff < 0;
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [60_000, "min"],
    [3_600_000, "hour"],
    [86_400_000, "day"],
    [604_800_000, "week"],
    [2_592_000_000, "month"],
    [31_536_000_000, "year"],
  ];
  let value = Math.round(abs / 60_000);
  let unit = "min";
  for (const [ms, name] of units) {
    if (abs >= ms) {
      value = Math.round(abs / ms);
      unit = name;
    }
  }
  if (abs < 60_000) return relativeTime(new Date(date.getTime() - 60_000));
  return future
    ? `in ${value} ${unit}${value === 1 ? "" : "s"}`
    : `${value} ${unit}${value === 1 ? "" : "s"} ago`;
}

export function formatDate(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDateTime(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function compact(input: number): string {
  return new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(input);
}

export function truncate(text: string, length = 180): string {
  if (text.length <= length) return text;
  return `${text.slice(0, length).trimEnd()}…`;
}
