import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Brain,
  Check,
  FileSpreadsheet,
  MessageSquare,
  Radio,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui";
import { aiEngineName } from "@/lib/ai";

export default function Home() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink-950/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-signal-500 shadow-[0_8px_24px_-8px_rgba(139,92,246,0.9)]">
              <Sparkles className="h-4 w-4 text-white" />
            </span>
            <span className="font-display text-[15px] tracking-tight text-mist-100">
              Community <span className="text-signal-500">Intelligence</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 text-xs text-mist-500 md:flex">
            <a href="#product" className="hover:text-mist-200">Product</a>
            <a href="#integrations" className="hover:text-mist-200">Integrations</a>
            <a href="#compliance" className="hover:text-mist-200">Compliance</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-ghost px-3 py-2 text-xs">Sign in</Link>
            <Link href="/signup" className="btn-primary px-3.5 py-2 text-xs">
              Start free <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="grid-fade absolute inset-0" />
          <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-20 sm:pt-28">
            <div className="mx-auto max-w-3xl text-center">
              <Badge tone="violet" className="mx-auto">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-signal-400" />
                {aiEngineName() === "openai" ? "AI engine connected" : "Works with or without an AI key"}
              </Badge>
              <h1 className="mt-6 font-display text-5xl font-normal leading-[1.02] tracking-tight text-mist-100 sm:text-7xl">
                Know what your market
                <br />
                is <span className="italic text-gradient">actually asking.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-mist-500">
                Community Intelligence monitors the forums, subreddits and feeds your customers use — then turns
                conversations into questions, buying intent and answers grounded in your own expertise.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                <Link href="/signup" className="btn-primary px-5 py-3">
                  Start free workspace <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn-secondary px-5 py-3">
                  Explore the demo
                </Link>
              </div>
              <p className="mt-3 text-[11px] text-mist-600">
                Official APIs · human approval before any reply · no scraping of private groups
              </p>
            </div>

            <div className="relative mx-auto mt-14 max-w-5xl">
              <div className="absolute -inset-x-8 -top-8 h-40 bg-signal-500/10 blur-3xl" />
              <div className="card relative overflow-hidden rounded-2xl border-white/[0.09]">
                <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-4 py-3">
                  <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
                  <span className="ml-3 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[10px] text-mist-600">
                    app.communityintelligence.ai
                  </span>
                </div>
                <div className="grid gap-4 p-4 sm:grid-cols-[180px_1fr] sm:p-5">
                  <div className="hidden space-y-1.5 border-r border-white/[0.06] pr-4 sm:block">
                    {["Overview", "Live Feed", "Questions", "Opportunities", "Competitor Intel", "Communities", "Response Studio", "Knowledge Base", "Reports"].map((item, i) => (
                      <div key={item} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[10px] ${i === 0 ? "bg-signal-500/10 text-mist-200" : "text-mist-600"}`}>
                        <span className={`h-1 w-1 rounded-full ${i === 0 ? "bg-signal-400" : "bg-white/15"}`} />
                        {item}
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[9px] uppercase tracking-[0.16em] text-mist-600">Solar intelligence · last 14 days</p>
                        <p className="mt-1 text-sm font-medium text-mist-100">What your market is saying</p>
                      </div>
                      <span className="badge border-good/20 bg-good/10 text-[9px] text-good">Analysed 2 min ago</span>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {[
                        { label: "Discussions", value: "1,284" },
                        { label: "Questions", value: "316" },
                        { label: "High intent", value: "42" },
                        { label: "Competitors", value: "87" },
                      ].map((m) => (
                        <div key={m.label} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
                          <p className="text-[8px] uppercase tracking-wider text-mist-600">{m.label}</p>
                          <p className="mt-1 text-base font-semibold text-mist-100">{m.value}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 grid gap-2 md:grid-cols-2">
                      <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
                        <p className="text-[8px] uppercase tracking-wider text-mist-600">Signal</p>
                        <p className="mt-1.5 text-[11px] leading-snug text-mist-300">
                          “Can I add a battery to my existing solar?” — asked 14 times this week.
                        </p>
                        <div className="mt-2 flex gap-1">
                          <span className="badge border-signal-500/25 bg-signal-500/10 text-[8px] text-signal-300">Home battery</span>
                          <span className="badge border-warn/25 bg-warn/10 text-[8px] text-warn">Question</span>
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
                        <p className="text-[8px] uppercase tracking-wider text-mist-600">Opportunity · 82</p>
                        <p className="mt-1.5 text-[11px] leading-snug text-mist-300">
                          Manchester homeowner requesting installer recommendations. Quote intent detected.
                        </p>
                        <p className="mt-2 text-[8px] text-signal-300">Draft a sourced reply →</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="product" className="mx-auto max-w-6xl px-5 py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="label">From noise to next action</p>
            <h2 className="mt-3 text-3xl font-medium tracking-tight text-mist-100">
              An analyst that never stops listening
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-mist-500">
              Six connected capabilities, one loop: listen, understand, prioritise, answer, report, improve.
            </p>
          </div>

          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Users,
                title: "Authorised monitoring",
                body: "RSS, Reddit OAuth, imports and approved sources. Each connector publishes its real status and compliance terms — no fake integrations.",
              },
              {
                icon: Brain,
                title: "Structured AI analysis",
                body: "Category, topic, sentiment, urgency, intent and opportunity score with reasons. Validated JSON, never free-text guesswork.",
              },
              {
                icon: MessageSquare,
                title: "Question intelligence",
                body: "Extracts the questions actually asked, deduplicates and clusters repeats so you see trends rather than one-off posts.",
              },
              {
                icon: Target,
                title: "Opportunity detection",
                body: "Finds quote requests, installer searches and comparisons, then explains exactly why a thread scored high.",
              },
              {
                icon: BookOpen,
                title: "Knowledge-grounded answers",
                body: "RAG over your website, documents and FAQs. Citations on every draft, and a clear no-answer path instead of invention.",
              },
              {
                icon: FileSpreadsheet,
                title: "Reports that travel",
                body: "Daily, weekly and monthly briefings with CSV and PDF export for the people who never log in.",
              },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="card card-hover p-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-signal-500/20 bg-signal-500/[0.08]">
                    <Icon className="h-4 w-4 text-signal-400" />
                  </span>
                  <h3 className="mt-4 text-sm font-medium text-mist-100">{f.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-mist-500">{f.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section id="integrations" className="border-y border-white/[0.06] bg-ink-900/40 py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="label">Honest integrations</p>
              <h2 className="mt-3 text-3xl font-medium tracking-tight text-mist-100">
                If a platform needs approval, we say so.
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-mist-500">
                Many tools imply they can monitor any Facebook group. They cannot. Community Intelligence only
                collects through official APIs, public feeds or data you import with permission — and each source
                shows its live connection status.
              </p>
              <Link href="/signup" className="btn-secondary mt-6 px-4 py-2.5 text-xs">
                See it in your workspace <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="space-y-2">
              {[
                { icon: Radio, name: "RSS / Atom feeds", status: "Available now", ok: true, note: "Any public publisher feed." },
                { icon: MessageSquare, name: "Reddit", status: "OAuth + approval", ok: false, note: "Official API; commercial use requires Reddit approval." },
                { icon: Share2, name: "Facebook", status: "Approval required", ok: false, note: "Meta-approved access only. No group scraping." },
                { icon: FileSpreadsheet, name: "CSV / JSON import", status: "Available now", ok: true, note: "For lawful exports and manual research." },
              ].map((i) => {
                const Icon = i.icon;
                return (
                  <div key={i.name} className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
                    <Icon className="h-4 w-4 shrink-0 text-mist-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-mist-200">{i.name}</p>
                      <p className="text-[11px] text-mist-600">{i.note}</p>
                    </div>
                    <span className={`badge shrink-0 ${i.ok ? "border-good/25 bg-good/10 text-good" : "border-warn/25 bg-warn/10 text-warn"}`}>
                      {i.status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="compliance" className="mx-auto max-w-6xl px-5 py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div className="card relative overflow-hidden p-7">
              <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-warn/10 blur-3xl" />
              <ShieldCheck className="h-7 w-7 text-warn" />
              <h3 className="mt-4 text-lg font-medium text-mist-100">Built for defensible collection</h3>
              <ul className="mt-4 space-y-2.5">
                {[
                  "Official APIs and authorised access only",
                  "No bypassing logins, group permissions, CAPTCHAs or rate limits",
                  "Full audit trail for collection and AI processing",
                  "Retention limits, deletion and source-level takedown",
                  "No training on collected content, no resale",
                  "No auto-posting and no impersonation — ever",
                ].map((item) => (
                  <li key={item} className="flex gap-2 text-xs leading-relaxed text-mist-400">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-good" /> {item}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="label">Why now</p>
              <h2 className="mt-3 text-3xl font-medium tracking-tight text-mist-100">
                Buying decisions happen in threads you never see.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-mist-500">
                A homeowner asks which battery to buy. Another complains about an installer. Someone compares
                your brand to a rival. By the time it reaches a lead form, the decision is often made.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-mist-500">
                Community Intelligence gives you the context to show up usefully — with the right answer, the right
                source, and a human choosing to press send.
              </p>
              <div className="mt-7 flex flex-col gap-2 sm:flex-row">
                <Link href="/signup" className="btn-primary px-4 py-2.5 text-xs">
                  Create your workspace <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link href="/login" className="btn-secondary px-4 py-2.5 text-xs">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.06] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 text-[11px] text-mist-600 sm:flex-row">
          <p>© {new Date().getFullYear()} Community Intelligence. All rights reserved.</p>
          <p>Built for authorised, human-reviewed community engagement.</p>
        </div>
      </footer>
    </div>
  );
}
