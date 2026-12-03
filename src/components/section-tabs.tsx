"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export function SectionTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <div className="flex flex-wrap gap-1.5">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "badge px-3 py-1.5 text-xs transition",
              active
                ? "border-signal-500/40 bg-signal-500/[0.12] text-signal-200"
                : "text-mist-400 hover:border-white/20 hover:text-mist-100",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

export const LEAD_TABS = [
  { href: "/app/opportunities", label: "Leads" },
  { href: "/app/questions", label: "Questions" },
  { href: "/app/studio", label: "Reply drafts" },
];

export const SOURCE_TABS = [
  { href: "/app/communities", label: "Sources" },
  { href: "/app/knowledge", label: "Knowledge" },
];
