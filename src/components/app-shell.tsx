"use client";

import {
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  Compass,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  MessagesSquare,
  Radio,
  Settings,
  Sparkles,
  Target,
  Trophy,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/feed", label: "Live Feed", icon: Radio },
  { href: "/app/questions", label: "Questions", icon: MessageSquare },
  { href: "/app/opportunities", label: "Opportunities", icon: Target },
  { href: "/app/competitors", label: "Competitor Intel", icon: Trophy },
  { href: "/app/communities", label: "Communities", icon: Compass },
  { href: "/app/studio", label: "Response Studio", icon: MessagesSquare },
  { href: "/app/knowledge", label: "Knowledge Base", icon: BookOpen },
  { href: "/app/reports", label: "Reports", icon: FileText },
  { href: "/app/notifications", label: "Notifications", icon: Bell },
  { href: "/app/settings", label: "Settings", icon: Settings },
];

type Project = { id: string; name: string; industry: string; isDemo: boolean };

export function AppShell({
  children,
  user,
  organisation,
  organisations,
  projects,
  projectId,
  unread,
  aiEngine,
}: {
  children: React.ReactNode;
  user: { name: string; email: string };
  organisation: { id: string; name: string; role: string };
  organisations: { id: string; name: string }[];
  projects: Project[];
  projectId: string;
  unread: number;
  aiEngine: "openai" | "heuristic";
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const project = useMemo(() => projects.find((p) => p.id === projectId), [projects, projectId]);

  async function switchWorkspace(projectIdNext: string, orgIdNext?: string) {
    await fetch("/api/workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: projectIdNext, organisationId: orgIdNext }),
    });
    startTransition(() => router.refresh());
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    startTransition(() => {
      router.push("/login");
      router.refresh();
    });
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <Link href="/app" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-signal-500 shadow-[0_8px_24px_-8px_rgba(139,92,246,0.9)]">
            <Sparkles className="h-4 w-4 text-white" />
          </span>
          <span className="font-display text-[15px] tracking-tight text-mist-100">
            Community <span className="text-signal-500">Intel</span>
          </span>
        </Link>
        <button className="text-mist-500 lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="mx-4 mb-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-[11px] font-semibold text-mist-300">
            {organisation.name.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-mist-200">{organisation.name}</p>
            <p className="text-[10px] capitalize text-mist-600">{organisation.role}</p>
          </div>
        </div>
        {organisations.length > 1 ? (
          <select
            className="input mt-2 px-2 py-1.5 text-[11px]"
            value={organisation.id}
            onChange={(e) => {
              switchWorkspace("", e.target.value);
            }}
            aria-label="Switch organisation"
          >
            {organisations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {NAV.map((item) => {
          const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                "group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition",
                active
                  ? "bg-signal-500/[0.12] text-mist-100"
                  : "text-mist-500 hover:bg-white/[0.04] hover:text-mist-200",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-signal-400" : "text-mist-600 group-hover:text-mist-400")} />
              <span>{item.label}</span>
              {item.href === "/app/notifications" && unread > 0 ? (
                <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-signal-500 px-1 text-[10px] font-semibold text-white">
                  {unread > 9 ? "9+" : unread}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/[0.06] p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-signal-500 to-cyan-500 text-xs font-semibold text-white">
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-mist-200">{user.name}</p>
            <p className="truncate text-[10px] text-mist-600">{user.email}</p>
          </div>
          <button onClick={logout} className="text-mist-600 transition hover:text-bad" aria-label="Sign out">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-white/[0.06] bg-ink-900/60 backdrop-blur-xl lg:block">
        {sidebar}
      </aside>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[270px] border-r border-white/10 bg-ink-900">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-ink-950/70 backdrop-blur-xl">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <button className="text-mist-400 lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>

            <div className="relative">
              <select
                className="appearance-none rounded-lg border border-white/[0.08] bg-white/[0.03] py-1.5 pl-8 pr-8 text-xs font-medium text-mist-200 outline-none hover:border-white/20"
                value={projectId}
                onChange={(e) => switchWorkspace(e.target.value)}
                aria-label="Switch project"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDemo ? " (demo)" : ""}
                  </option>
                ))}
              </select>
              <Building2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-600" />
            </div>

            {project?.isDemo ? (
              <span className="badge border-warn/25 bg-warn/[0.08] text-warn">Demo data</span>
            ) : null}

            <span className="ml-auto hidden text-[11px] text-mist-600 sm:block">
              {aiEngine === "openai" ? "AI engine connected" : "Offline analysis engine"}
            </span>

            <Link
              href="/app/notifications"
              className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-mist-400 transition hover:text-mist-100"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal-500 px-1 text-[9px] font-bold text-white">
                  {unread > 9 ? "9+" : unread}
                </span>
              ) : null}
            </Link>

            <Link
              href="/app/studio"
              className="hidden items-center gap-1.5 rounded-lg bg-signal-500 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-signal-600 sm:flex"
            >
              <Sparkles className="h-3.5 w-3.5" /> Draft a reply
            </Link>
          </div>
          {project?.isDemo ? (
            <div className="border-t border-warn/15 bg-warn/[0.05] px-4 py-1.5 text-center text-[11px] text-warn/90">
              Demo workspace — the discussions, questions and reports below are clearly-labelled sample data, not live collection.
            </div>
          ) : null}
          {pending ? <div className="h-0.5 animate-pulse bg-signal-500" /> : null}
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
