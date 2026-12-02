# Deploying and sharing Community Intelligence

The app is a full Node.js web service with Postgres/pgvector and a background worker, so it
needs a host that can run a container (or Vercel functions plus an external cron), not a static
site host.

## What you need in every environment

- A Postgres database **with the `vector` extension** (Neon, Supabase, Railway Postgres, Render
  Postgres, or your own).
- `DATABASE_URL`, `APP_URL` (your public HTTPS URL), `CRON_SECRET`.
- Optional: `AI_PROVIDER` + provider key/model, Reddit OAuth, SMTP.
- `INLINE_WORKER=true` for a single service (this app includes the worker in-process).
  For a separate worker service, set `INLINE_WORKER=false` and run `npm run worker`.

The container image already runs migrations through the compose `migrate` service. For a
platform that runs only one web service, run `npm run db:migrate` once from CI or a release
command before starting the app.

## Option A — Railway or Render (recommended for this stack)

Both run the included Dockerfile and give you a public HTTPS URL.

1. Create a Postgres database with pgvector:
   - Neon (free tier) or Supabase: create a project, enable `vector` (Neon supports
     `CREATE EXTENSION vector`), copy the pooled connection string.
   - Railway Postgres: check `CREATE EXTENSION vector;` works; otherwise use Neon.
2. Create a service from this repository using the Dockerfile (`docker build` target `runner`).
3. Set environment variables:
   ```
   DATABASE_URL=postgres://...
   APP_URL=https://your-service.up.railway.app
   CRON_SECRET=<random 32+ chars>
   AI_PROVIDER=gemini            # or openai / xai / ollama / openrouter
   GEMINI_API_KEY=...
   AI_MODEL=gemini-2.5-flash
   INLINE_WORKER=true
   ```
4. Run `node scripts/prepare-standalone.mjs` in the build (already part of `npm run build`) and
   start with `node .next/standalone/server.js` (the Docker CMD does this).
5. Run migrations once: `npm run db:migrate` against `DATABASE_URL`, or deploy the compose
   `migrate` service.
6. Open the URL, create your workspace, connect sources/knowledge, and share the link.

Railway/Render both support a separate worker process if you set `INLINE_WORKER=false` and use
`npm run worker` as a second service — useful for heavier monitoring.

## Option B — Vercel + Neon/Supabase

Vercel can host the Next.js app, but there is no long-lived process for the inline worker:

- Set `INLINE_WORKER=false`.
- Add a Vercel Cron job (or an external scheduler) calling
  `POST https://your-app/api/jobs/tick` with `Authorization: Bearer $CRON_SECRET`.
- On Hobby plans cron frequency is limited; use a Pro plan or an external cron for responsive
  ingestion.
- The scheduled tick processes a bounded number of jobs per call (25), so use a frequent cron.

This works, but the container option is a better fit because the worker and report schedules are
designed for a persistent process.

## Option C — Cloudflare

Cloudflare can run this, but it is not a drop-in static/Pages deploy:

- **Cloudflare Containers** can run the Docker image as-is. Point `DATABASE_URL` at Neon or
  Supabase (pgvector), set the same environment variables, and expose the container through a
  Worker. This keeps the inline worker and avoids code changes. Containers require a paid plan
  and a Wrangler configuration.
- **Workers + OpenNext** would require porting work: Hyperdrive for Postgres, `nodejs_compat`
  for crypto/PDF/document libraries, Cloudflare Cron Triggers instead of `setInterval`, and a
  compatible Postgres driver. The current auth uses Node `scrypt`; that would need Web Crypto
  PBKDF2. This is a larger migration and should be treated as a separate project.
- Cloudflare Pages alone cannot host this app (it is dynamic SSR + database + worker).

If Cloudflare is a hard requirement, Cloudflare Containers is the shortest path; otherwise
Railway/Render is the least effort.

## Option D — your own VPS

```bash
git clone <repo> && cd community-intelligence
cp .env.example .env   # set DATABASE_URL, APP_URL=https://..., CRON_SECRET
docker compose up -d --build
```

Put Caddy/nginx in front for TLS, set `APP_URL` to the HTTPS URL, and keep port 3000 private.
`POST /api/jobs/tick` is protected by `CRON_SECRET`; call it from cron if you disable the inline
worker.

## Sharing safely

- Use HTTPS in production. With `APP_URL=https://...` session cookies are marked `Secure`
  automatically; you can force it with `COOKIE_SECURE=true`.
- Set a strong `CRON_SECRET`; never expose `/api/jobs/tick` without the header.
- Use a managed Postgres with backups. The queue, embeddings and all tenant data live there.
- Workspace data is isolated per organisation; create separate workspaces per client if you
  share the deployment with multiple businesses.
- Secrets are runtime environment variables. The standalone build strips `.env`, and the Docker
  build excludes it, so do not commit real keys.

## Current local demo endpoints

While testing on this machine:

- `http://localhost:3000` — standalone production build (Ollama enabled via `.env`).
- `http://localhost:3100` — Docker image (offline engine) against the same Postgres container.
- Postgres/pgvector: `localhost:5433` (`ci-postgres`).

These are local only; for a public link, deploy using one of the options above.
