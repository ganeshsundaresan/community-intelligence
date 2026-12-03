import {
  ArrowUpRight,
  CircleDot,
  FileText,
  Globe,
  MessageSquare,
  Rss,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

const TONES = {
  neutral: "border-white/10 bg-white/[0.04] text-mist-300",
  violet: "border-signal-500/30 bg-signal-500/10 text-signal-300",
  cyan: "border-warn/30 bg-warn/10 text-warn",
  good: "border-good/25 bg-good/10 text-good",
  warn: "border-warn/25 bg-warn/10 text-warn",
  bad: "border-bad/25 bg-bad/10 text-bad",
} as const;

export type Tone = keyof typeof TONES;

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return <span className={cn("badge", TONES[tone], className)}>{children}</span>;
}

export function Card({
  children,
  className,
  hover = false,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return <div className={cn("card", hover && "card-hover", className)}>{children}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? <p className="label mb-2">{eyebrow}</p> : null}
        <h1 className="font-display text-[30px] font-normal leading-[1.05] tracking-tight text-mist-100 sm:text-[36px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm text-mist-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03]">
        <Sparkles className="h-5 w-5 text-signal-400" />
      </div>
      <h3 className="text-base font-medium text-mist-100">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-mist-500">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </Card>
  );
}

export function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "violet",
  href,
}: {
  label: string;
  value: string | number;
  detail?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  href?: string;
}) {
  const inner = (
    <Card hover={!!href} className="relative overflow-hidden p-5">
      <div className="flex items-start justify-between">
        <p className="label">{label}</p>
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", TONES[tone])}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-mist-100">{value}</p>
      {detail ? <p className="mt-1 text-xs text-mist-500">{detail}</p> : null}
      {href ? <ArrowUpRight className="absolute bottom-4 right-4 h-4 w-4 text-mist-600" /> : null}
    </Card>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function SentimentBadge({ sentiment }: { sentiment: string | null | undefined }) {
  if (!sentiment) return <Badge>Unscored</Badge>;
  const tone: Tone =
    sentiment === "positive" ? "good" : sentiment === "negative" ? "bad" : sentiment === "mixed" ? "warn" : "neutral";
  return <Badge tone={tone}>{sentiment}</Badge>;
}

export function PriorityBadge({ value }: { value: string | null | undefined }) {
  const tone: Tone = value === "high" ? "bad" : value === "medium" ? "warn" : "neutral";
  return <Badge tone={tone}>{value ?? "—"}</Badge>;
}

export function LevelBadge({ level }: { level: string }) {
  const tone: Tone = level === "high" ? "violet" : level === "medium" ? "cyan" : "neutral";
  return <Badge tone={tone}>{level} intent</Badge>;
}

export function StatusDot({ status }: { status: string }) {
  const color =
    status === "connected"
      ? "bg-good"
      : status === "needs_credentials" || status === "needs_approval"
        ? "bg-warn"
        : status === "error"
          ? "bg-bad"
          : "bg-mist-600";
  return <span className={cn("inline-block h-1.5 w-1.5 rounded-full", color)} />;
}

export function SourceIcon({ type, className }: { type: string; className?: string }) {
  const Icon =
    type === "reddit"
      ? MessageSquare
      : type === "reddit_rss" || type === "reddit_archive"
        ? Rss
        : type === "rss"
          ? Rss
          : type === "facebook"
            ? Users
            : type === "import"
              ? Upload
              : type === "website"
                ? Globe
                : FileText;
  return (
    <span
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-mist-400",
        className,
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function ComplianceNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-warn/20 bg-warn/[0.06] px-3.5 py-3 text-xs leading-relaxed text-warn/90">
      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

export function AiEngineBadge({ engine }: { engine: string | null | undefined }) {
  if (!engine) return null;
  return (
    <Badge tone={engine === "openai" ? "violet" : "neutral"}>
      <CircleDot className="h-2.5 w-2.5" />
      {engine === "openai" ? "AI" : "Offline engine"}
    </Badge>
  );
}
