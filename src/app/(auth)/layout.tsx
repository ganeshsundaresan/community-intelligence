import { Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden border-r border-white/[0.06] lg:block">
        <div className="grid-fade absolute inset-0" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-signal-500">
              <Sparkles className="h-4 w-4 text-white" />
            </span>
            <span className="text-sm font-semibold text-mist-100">
              Community <span className="text-signal-300">Intelligence</span>
            </span>
          </Link>

          <div className="max-w-md">
            <p className="label mb-4">Always-on market listening</p>
            <h2 className="font-display text-4xl leading-tight tracking-tight text-mist-100">
              The questions your buyers ask — <span className="italic text-signal-500">before they ask you.</span>
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-mist-500">
              Monitor authorised communities, surface real purchase intent, and answer with your own expertise. Human approval on every reply.
            </p>
            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-white/[0.08] pt-6 text-xs text-mist-500">
              <div><p className="text-lg font-semibold text-mist-200">18</p><p>Solar categories</p></div>
              <div><p className="text-lg font-semibold text-mist-200">RAG</p><p>Cited answers</p></div>
              <div><p className="text-lg font-semibold text-mist-200">0</p><p>Auto-posts</p></div>
            </div>
          </div>

          <p className="text-[11px] text-mist-600">Official APIs and permitted sources only.</p>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-signal-500">
              <Sparkles className="h-4 w-4 text-white" />
            </span>
            <span className="text-sm font-semibold text-mist-100">Community Intelligence</span>
          </Link>
          {children}
        </div>
      </div>
    </div>
  );
}
