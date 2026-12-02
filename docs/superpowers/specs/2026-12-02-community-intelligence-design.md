# Community Intelligence AI — Design

## Intent

A multi-tenant SaaS that monitors authorised communities (Reddit, RSS, public feeds, imports),
uses an LLM to extract questions, opportunities, sentiment and competitor mentions, and answers
those questions from the customer's own knowledge base — with a human approving every response.

First vertical: UK solar and battery storage. The architecture is vertical-agnostic
(categories, keywords and prompts are per-project configuration).

## Goals

- Working end-to-end flow: source → fetch → normalise → dedupe → AI analyse → questions,
  opportunities, competitor mentions, notifications → dashboard, reports, response drafts.
- Real integrations where no approval is needed (RSS, CSV/JSON, manual content).
- Real Reddit OAuth integration that activates when `REDDIT_CLIENT_ID/SECRET` are set, and
  visibly reports `needs_credentials` otherwise. Facebook connector is present as an explicit
  "requires Meta approval / use import" status — it never pretends to collect data.
- RAG over a per-project knowledge base (URL, sitemap, PDF/DOCX/TXT/MD upload, manual text)
  with citations and a "no reliable answer" path.
- Human-in-the-loop response studio. No auto-posting anywhere in the codebase.
- Tenant isolation enforced server-side; audit trail for collection and AI processing.
- Deployable: Dockerfile, docker-compose (app + worker + Postgres/pgvector), health check,
  protected cron endpoint, `.env.example`, migrations, tests.

## Non-goals

- No bypassing any platform access control, CAPTCHA, rate limit or private group.
- No autonomous posting to Reddit/Facebook or any other community.
- No fine-tuning or training on collected content.
- No billing/subscriptions in v1 (plan field reserved).
- No generic web scraping engine; arbitrary-page crawling is limited to the user's own
  knowledge-base URLs with robots.txt respect and a clear user-agent.

## Anti-goals

- Fabricated metrics, fabricated integrations, or demo data presented as live.
- Auto-generated answers without a knowledge-base source when no reliable answer exists.

## Stack (chosen)

- Next.js (App Router) + React + TypeScript + Tailwind CSS v4. Hand-built UI components in the
  shadcn style rather than pulling the generator (fewer moving parts, same design language).
- PostgreSQL 16 + pgvector (docker image `pgvector/pgvector:pg16`), Drizzle ORM + drizzle-kit.
- `postgres` (postgres.js) driver.
- Auth: first-party email/password, scrypt hashes, opaque session tokens hashed in DB,
  httpOnly cookies, role-based access (owner/admin/member).
- Background processing: Postgres-backed job queue (`FOR UPDATE SKIP LOCKED`) plus a worker
  process and a protected `/api/jobs/tick` cron endpoint. This is a deliberate equivalent of
  BullMQ — one less service, transactional with the data, easy to test. Redis can be added
  later without changing job semantics.
- AI: OpenAI, xAI Grok, Google Gemini, Ollama free weights, or OpenRouter — all through the
  OpenAI-compatible chat/embeddings shape, configurable via environment, with zod-validated
  structured JSON. When no provider is configured, a deterministic heuristic analyser and local
  hash embeddings keep the product functional; every AI output records the engine used and the
  UI labels it.
- Documents: `unpdf` (PDF), `mammoth` (DOCX), `cheerio` (HTML), stored on disk in dev and
  S3-compatible storage via env in production (S3 adapter included).
- PDF reports: `pdf-lib`. Email: SMTP via `nodemailer` when configured, otherwise in-app only.

## Data model (core)

users, sessions, organisations, organisation_members, projects, sources, source_runs,
discussions, comments, questions, question_clusters, ai_classifications, opportunities,
competitors, competitor_mentions, knowledge_documents, knowledge_chunks,
suggested_responses, notifications, reports, integration_logs, audit_logs, jobs.

Every tenant-owned row is reachable through `project_id → projects.org_id`; all reads/writes
go through an authorisation helper that checks membership. `embedding vector(1536)` on chunks
and questions with an HNSW cosine index.

## Flows

### Ingestion
Scheduler enqueues due sources → worker claims job → connector fetches → normalise to
`NewItem[]` → SHA-256 dedupe per (source, externalId) + content hash → insert discussions →
enqueue `analyse_discussion` for each → connector result recorded on `source_runs` and
`integration_logs`. One failing source never blocks another (jobs are independent, retries
with backoff, status recorded on the source).

### Analysis
LLM (or heuristic) returns a zod-validated object: category, topics, sentiment, urgency,
relevance, purchase intent, question(s), problem, products/brands/competitors, opportunity
level + reasons, recommended next action. Stored on the discussion + `ai_classifications`.
Questions are deduped by normalised text; similar questions are clustered by embedding
similarity. Opportunities and competitor mentions are materialised as rows, with notifications
on high priority (deduped by key). The analysis of a comment includes its parent discussion
for context.

### Knowledge + response
Ingestion → text extraction → chunking (~800 chars, overlap) → embeddings → pgvector.
Question answer: embed question → top-k chunks for the project → if best similarity below
threshold, return "no reliable answer" with the closest references. Response generator uses
discussion + intent + retrieved chunks, style preset, strict "do not invent" system prompt,
citations. Drafts are stored with status `draft`; a human approves/rejects; nothing is posted.

### Reports
Daily/weekly/monthly aggregation SQL + LLM narrative (heuristic narrative fallback).
Export CSV and PDF from stored report JSON.

## UI

Premium dark "signal room" aesthetic: near-black base, violet/cyan accents, tight typography,
glassy panels, custom SVG charts (no chart dependency). Screens: Overview, Live Feed, Questions,
Opportunities, Competitors, Communities, Response Studio, Knowledge Base, Reports,
Notifications, Settings. Empty states explain what to connect next. Demo workspace badge.

## Compliance

Per-source `status` + `compliance` text shown in the UI. Reddit: official OAuth API, read-only,
rate-limit aware, commercial use requires Reddit approval. Facebook: no collection unless an
approved method is configured; import only. Collection is logged in `audit_logs`. Retention
setting per project (days) and document deletion supported. No auto-posting.

## Testing

- Vitest unit tests: analyser heuristic, chunker, embeddings/cosine, dedupe hashing,
  opportunity rules, CSV import parsing, auth hashing, connector normalisation.
- Integration: a scripted end-to-end pass against a real Postgres container — signup, create
  project, add RSS source, sync, analyse, ask KB, generate draft, generate report, export.
- Build/typecheck/lint, then run the app and exercise every page and API route, including
  failure paths (Reddit without credentials, empty knowledge base, bad login).

## Deployment

Multi-stage Dockerfile (Next standalone), worker image/command, docker-compose with
Postgres/vector, health endpoint, migration runner, cron secret, env-driven config.
