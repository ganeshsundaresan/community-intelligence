# Community Intelligence AI

An AI-powered community intelligence platform for businesses: monitor authorised communities,
extract real customer questions and buying intent, track competitors, and draft answers grounded
in your own knowledge base — with a human approving every reply.

First vertical: **UK solar and battery storage**, but projects are topic-agnostic — categories,
keywords, industry and prompts are per-project, and a non-solar project can classify freely.

**Live:** https://app-production-1b908d34.up.railway.app

![status](https://img.shields.io/badge/status-live-34d399) ![stack](https://img.shields.io/badge/Next.js-16-black) ![db](https://img.shields.io/badge/Postgres%20%2B-pgvector-336791) ![tests](https://img.shields.io/badge/tests-39%20unit%20%2B%2054%20e2e-34d399)

---

## What is included

| Area | Status |
| --- | --- |
| Multi-tenant auth, organisations, roles, sessions | Working |
| Projects with configurable industry, keywords, 18 solar categories | Working |
| Source connectors: RSS/Atom, Reddit public archive, Reddit OAuth, CSV/JSON import | Working (OAuth needs credentials; archive needs none) |
| Facebook connector | Deliberately approval-gated; no scraping |
| Scheduled ingestion, dedupe, retries, source health, audit log | Working |
| AI analysis: category, topics, sentiment, urgency, intent, opportunity score + reasons | Working |
| Question extraction, normalisation, embedding clustering | Working |
| Knowledge base: URLs, sitemaps, PDF/DOCX/TXT/MD, manual text | Working |
| pgvector RAG with citations and a clear "no reliable answer" path | Working |
| Response studio with styles, citations, approve/reject, copy | Working |
| Competitor watchlist, mentions, sentiment, comparison context | Working |
| Daily/weekly/monthly reports with CSV and PDF export | Working |
| In-app notifications + optional SMTP email, dedupe | Working |
| Demo workspace, clearly labelled | Working |
| Dockerfile, docker-compose (app + migrations + pgvector), health check, cron endpoint | Working |

No auto-posting exists anywhere in the codebase. The platform never impersonates a customer.

---

## Quick start (local)

Requirements: **Node 24+**, **Docker** (for Postgres + pgvector), and optionally **Ollama** for
local free-weight models.

```bash
# 1. Environment
cp .env.example .env
# Edit DATABASE_URL if your Postgres is not on localhost:5433

# 2. Postgres + pgvector
docker run -d --name ci-postgres \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=community_intelligence \
  -p 5433:5432 pgvector/pgvector:pg16

# 3. Install and migrate
npm install --legacy-peer-deps
npm run db:migrate

# 4. Run
npm run dev
```

Open http://localhost:3000, create a workspace, then click **Load labelled demo data** on the
empty dashboard to explore every screen with sample data. Demo data is visibly marked and is
stored in your own workspace (it is not live collection).

> The default `.env` uses local Ollama. If you do not run Ollama, set `AI_PROVIDER=` and the
> deterministic offline engine runs instead — all screens and flows still work, and every AI
> output is labelled with the engine that produced it.

### AI providers

All providers use the OpenAI-compatible chat/embeddings shape, configured by environment:

| Provider | `AI_PROVIDER` | Key | Default model |
| --- | --- | --- | --- |
| OpenAI | `openai` | `OPENAI_API_KEY` or `AI_API_KEY` | `gpt-4o-mini` |
| xAI Grok | `xai` | `XAI_API_KEY` | `grok-4` |
| Google Gemini | `gemini` | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | `gemini-2.5-flash` |
| Ollama (free weights) | `ollama` | none | `qwen2.5:1.5b` |
| OpenRouter | `openrouter` | `OPENROUTER_API_KEY` | `google/gemini-2.5-flash` |
| Any compatible API | `compatible` | `AI_API_KEY` | via `AI_BASE_URL` |

Override with `AI_MODEL` and `AI_EMBEDDING_MODEL`. Provider defaults can be overridden with
`AI_BASE_URL`. Embedding dimensions are normalised to the fixed 1536-dim pgvector column; if an
embedding endpoint is unavailable, the platform falls back to deterministic local hash
embeddings so ingestion and retrieval keep working.

**Ollama quick setup**

```bash
ollama pull qwen2.5:1.5b
ollama pull nomic-embed-text
# .env
AI_PROVIDER=ollama
AI_BASE_URL=http://127.0.0.1:11434/v1
AI_MODEL=qwen2.5:1.5b
AI_EMBEDDING_MODEL=nomic-embed-text
AI_TIMEOUT_MS=180000
```

CPU inference is slower (tens of seconds per analysis). Commercial providers are much faster.
Bulk question answering during ingestion uses a cheap extractive pass; clicking **Regenerate
answer** or **Generate draft** uses the full LLM. This keeps local models usable.

### Reddit (two routes)

**Public archive — works without credentials, for any topic.** Choose **Reddit subreddit (public
archive, no login)** when adding a source. Enter a topic such as `skincare`, `perfume`, `cycling`
or `home battery` and leave the subreddit empty: the connector discovers relevant public
subreddits, pulls their newest posts, and filters locally. Or name a subreddit such as `solar` or
`solarUK` to monitor just that community. It reads newest public posts and top comments through the
[Arctic Shift](https://github.com/ArthurHeitmann/arctic_shift) public archive API. No OAuth app,
login cookie or approval is needed. New posts appear within minutes; score and comment counts can
lag for the first ~36 hours. This is a third-party archive, not Reddit's official API — Reddit's
terms still apply and commercial monitoring may require Reddit's written permission.

Direct scraping of `reddit.com/r/.../.json` and `old.reddit.com` now returns **403 / a login wall**
for unauthenticated clients, so the archive is the keyless route that still returns current data.
The Medium-style scraper is included as `scripts/reddit_scraper.py`; it tries Reddit's public JSON
first and falls back to the archive, then writes import-ready JSON:

```bash
python scripts/reddit_scraper.py --query skincare --limit 25 --comments 10 --out reddit.json
python scripts/reddit_scraper.py --subreddit solar --limit 25 --comments 10 --out solar.json
# then: Communities → CSV / JSON import → choose the JSON file (or paste it)
```

A topic-only run discovers relevant subreddits automatically, so the same command works for any
vertical.

The importer accepts a file picker or pasted text, so the script can feed the app directly
without any Reddit login.

**Official OAuth — for site-wide topic search or a approved commercial feed.** Reddit's
Responsible Builder Policy closed self-service app creation; approved accounts can create a web
app at https://www.reddit.com/prefs/apps. Then:

1. Set `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, and a descriptive `REDDIT_USER_AGENT`.
2. Record Reddit's written commercial approval in Settings before commercial collection.
3. Until that is in place, official Reddit sources remain visibly `needs_credentials`; the public
   archive source is unaffected.

### Facebook

The Facebook connector is intentionally non-collecting. Meta does not permit arbitrary Group
scraping; access needs an approved Meta integration and group-admin consent. The UI says so and
points to **CSV/JSON import** for data you are lawfully allowed to process. No private or
restricted content is ever fetched.

---

## Architecture

```
Next.js App Router (UI + REST)
        │
        ▼
Postgres 16 + pgvector ──── Drizzle ORM + SQL migrations
        │
        ├── jobs (DB queue, SKIP LOCKED) ── inline worker (default) or `npm run worker`
        │        ├── sync_source      → connectors → dedupe → discussions
        │        ├── analyse_discussion → LLM/heuristic → questions/clusters/opportunities/mentions
        │        ├── ingest_document  → extract → chunk → embed → pgvector
        │        ├── generate_report  → aggregates + narrative → reports
        │        ├── email_notification → SMTP if configured
        │        └── cleanup          → retention + job trimming
        │
        └── Connector interface: RSS/Atom · Reddit archive · Reddit OAuth · CSV/JSON import · Facebook (gated)
```

- **Multi-tenancy:** every tenant row is reached through `project → organisation`; server helpers
  verify membership on every page/API call. Cross-tenant access is covered by e2e tests.
- **Queue:** transactional Postgres jobs with retries/backoff, stale-worker recovery and dedupe
  keys. `INLINE_WORKER=true` keeps a single container self-running; set it to `false` and run
  `npm run worker` when you want a dedicated worker process.
- **AI output safety:** zod-validated structured JSON, tolerant JSON extraction for small local
  models, category/competitor guards, extraction-first grounding, citation display and a
  mandatory human approval step.
- **Demo mode:** when no provider is configured, a deterministic keyword/rule engine and hash
  embeddings run instead. Outputs record `heuristic` and the UI labels them. Nothing is faked to
  look live.

### Key API routes

```
POST /api/auth/signup | login | logout        POST /api/onboarding
GET  /api/projects                          POST /api/workspace
GET/POST /api/sources                       PATCH/DELETE /api/sources/:id
POST /api/sources/:id/sync                  POST /api/import
GET  /api/feed                              GET /api/questions
POST /api/questions/:id/answer              PATCH /api/questions/:id
GET  /api/opportunities                     PATCH /api/opportunities/:id
GET/POST /api/competitors                   DELETE /api/competitors/:id
GET/POST /api/responses                     PATCH /api/responses/:id
GET/POST /api/knowledge                     POST /api/knowledge/upload
POST /api/knowledge/:id/reindex             DELETE /api/knowledge/:id
GET/POST /api/reports                       GET /api/reports/:id/export?format=csv|pdf
GET/PATCH /api/notifications                PATCH /api/settings
POST /api/jobs/tick (cron secret)           GET /api/health
POST /api/demo/seed
```

---

## Testing

```bash
npm run typecheck     # TypeScript
npm run lint          # ESLint
npm test              # 39 unit tests (analysis, clustering, chunking, CSV/JSON, feeds, RAG json, URL safety, exports, auth)
npm run build         # production build (works without a database)

# With the dev server running:
npm run test:e2e      # 54 API + page checks against a real database
npm run test:visual   # headless Edge screenshots + console/overflow checks (.screenshots/)
```

The e2e suite covers signup/login protection, demo seeding, AI fields, question clustering,
opportunity reasons, KB answers, response approval, report CSV/PDF, notifications, honest
Reddit/Facebook states, live RSS ingestion, CSV import, file upload → indexing, cron protection,
settings, cross-tenant blocking, the discussion detail page and all app pages. It has been run
against both the standalone production build and the Docker image.

---

## Deployment

### Docker Compose

```bash
cp .env.example .env        # set secrets, AI keys, CRON_SECRET
docker compose up --build
```

Services: `db` (pgvector), `app` (Next standalone; runs database migrations at startup and
includes the inline worker). The app exposes `/api/health` and is health-checked.

For a platform with a cron service, disable the inline worker and call the protected tick:

```bash
INLINE_WORKER=false
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/jobs/tick
```

### Environment

See `.env.example`. Important production values:

- `DATABASE_URL` — Postgres with the `vector` extension available.
- `APP_URL` — used in notification emails.
- `CRON_SECRET` — required for `/api/jobs/tick` in production.
- `AI_PROVIDER` + provider key/model — optional; offline mode is supported.
- `REDDIT_*` — optional; compliance-gated.
- `SMTP_*` — optional email delivery; in-app notifications always work.
- `CRAWLER_USER_AGENT` — identify your crawler for knowledge-base fetches.
- `RAG_MIN_SCORE` — similarity floor (default 0.15).
- `INLINE_WORKER` — `true` for single-container deployments, `false` with a dedicated worker.

The standalone build intentionally strips `.env` from the output so secrets are not shipped in
the artefact. Locally, `npm start` loads `.env` from the project root with
`--env-file-if-exists=.env`; in containers, pass environment variables at runtime (docker-compose
does this). Changing `.env` for a standalone build does not require a rebuild when started this
way.

### Hardening before public launch

- Replace the in-memory rate limiter with Redis/Upstash if you run multiple app instances.
- Serve over HTTPS and set a real `APP_URL`; session cookies become `secure` automatically in
  production.
- Back up Postgres; the queue and pgvector indexes live in the same database.
- Review `docs/superpowers/specs/2026-12-02-community-intelligence-design.md` for the design
  decisions and compliance notes.

---

## Compliance & privacy

- Official APIs and authorised sources only; no bypassing logins, group permissions, CAPTCHAs or
  rate limits.
- Per-source compliance text and real connection status (`connected`, `needs_credentials`,
  `needs_approval`, `error`, `paused`) are shown in the UI.
- Collection and AI processing are written to an audit log; integration failures are logged per
  source.
- Retention is configurable per workspace and enforced by a daily cleanup job. Deleting a source
  deletes its discussions.
- No training on collected content, no resale/redistribution, no auto-posting, no impersonation.
- Opportunity scores are decision support, not certainty; competitor sentiment reflects what
  community members wrote, not verified performance claims.

## Known limitations / next steps

- Billing/plans are not implemented (plan field is reserved).
- Facebook needs a Meta-approved integration before it can collect; import is the supported path.
- Official Reddit API needs credentials and Reddit's commercial approval (the public archive route needs neither).
- Email delivery needs SMTP; otherwise alerts stay in-app.
- Knowledge-base originals are not retained in S3; extracted text is stored in Postgres. An
  S3-compatible storage adapter is the next storage step for large document libraries.
- SSO/SCIM, team invitations, and multi-project dashboards beyond the switcher are out of scope
  for v1.
