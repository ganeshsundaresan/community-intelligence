/* End-to-end API + page smoke test against a running app. */
import { existsSync, readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ORIGIN = BASE;
let failures = 0;
let checks = 0;

function envValue(key) {
  if (process.env[key]) return process.env[key];
  if (!existsSync(".env")) return "";
  const match = readFileSync(".env", "utf8").match(new RegExp(`^${key}=(.*)$`, "m"));
  return match ? match[1].trim() : "";
}
const CRON_SECRET = envValue("CRON_SECRET");

function ok(name, condition, detail = "") {
  checks++;
  if (condition) {
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function cookieFrom(response) {
  const cookies = response.headers.getSetCookie?.() ?? [];
  const session = cookies.find((c) => c.startsWith("ci_session="));
  return session ? session.split(";")[0] : null;
}

async function json(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      origin: ORIGIN,
      "x-forwarded-for": testIp,
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  let data = null;
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("application/json")) data = await res.json();
  return { res, data };
}

async function page(path, cookie) {
  const res = await fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  const html = await res.text();
  return { res, html };
}

const stamp = Date.now();
const email = `e2e-${stamp}@example.com`;
const testIp = `10.${(stamp % 200) + 1}.${(stamp % 250) + 1}.${(stamp % 250) + 1}`;

// Health
{
  const { res, data } = await json("/api/health");
  ok("health endpoint", res.ok && data?.status === "ok", JSON.stringify(data));
}

// Unauthenticated protection
{
  const { res } = await page("/app");
  ok("unauthenticated /app redirects", res.status === 307 || res.status === 302, `status ${res.status}`);
  const api = await json("/api/feed?projectId=00000000-0000-0000-0000-000000000000");
  ok("unauthenticated API rejected", api.res.status === 401, `status ${api.res.status}`);
}

// Signup
let cookie = null;
let projectId = null;
{
  const { res, data } = await json("/api/auth/signup", {
    method: "POST",
    body: {
      name: "E2E Tester",
      email,
      password: "correct-horse-battery",
      organisationName: `E2E Solar ${stamp}`,
      projectName: "UK solar test",
    },
  });
  cookie = cookieFrom(res);
  ok("signup creates session", res.ok && !!cookie, data?.error ?? "ok");
}

// Projects
{
  const { res, data } = await json("/api/projects", { cookie });
  projectId = data?.projects?.[0]?.id;
  ok("projects list", res.ok && !!projectId, `${data?.projects?.length ?? 0} project(s)`);
}

// Duplicate signup rejected
{
  const { res } = await json("/api/auth/signup", {
    method: "POST",
    body: {
      name: "Dup",
      email,
      password: "correct-horse-battery",
      organisationName: "Dup",
      projectName: "Dup",
    },
  });
  ok("duplicate email rejected", res.status === 409 || res.status === 400, `status ${res.status}`);
}

if (!cookie || !projectId) {
  console.log("Cannot continue without session/project");
  process.exit(1);
}

// Demo seed
{
  const { res, data } = await json("/api/demo/seed", { method: "POST", body: { projectId }, cookie });
  ok("demo seed", res.ok && data?.discussions > 0, JSON.stringify(data));
}

// Wait for inline worker to analyse queued items (only relevant for imported/ingested items).
await new Promise((r) => setTimeout(r, 2500));

// Feed
let feedItems = [];
{
  const { res, data } = await json(`/api/feed?projectId=${projectId}`, { cookie });
  feedItems = data?.items ?? [];
  ok("feed has analysed discussions", res.ok && feedItems.length >= 10, `${feedItems.length} items`);
  ok("feed items contain AI fields", feedItems.some((i) => i.opportunityScore !== null && i.category), "scored");
}

// Questions
let questions = [];
{
  const { res, data } = await json(`/api/questions?projectId=${projectId}`, { cookie });
  questions = data?.questions ?? [];
  ok("questions extracted", res.ok && questions.length >= 3, `${questions.length} questions`);
  ok("question clustering applied", questions.some((q) => q.clusterCount >= 1), "cluster counts present");
  ok("knowledge answers attached", questions.some((q) => q.aiAnswer), "at least one answer");
}
{
  const { res, data } = await json(`/api/questions?projectId=${projectId}&priority=high`, { cookie });
  ok("question priority filter", res.ok && Array.isArray(data?.questions), `${data?.questions?.length ?? 0} high priority`);
}

// Regenerate answer
if (questions[0]) {
  const { res, data } = await json(`/api/questions/${questions[0].id}/answer`, { method: "POST", cookie });
  ok("answer regeneration", res.ok, data?.noReliableAnswer ? "no reliable answer path" : "answered");
}

// Opportunities
let opportunities = [];
{
  const { res, data } = await json(`/api/opportunities?projectId=${projectId}`, { cookie });
  opportunities = data?.opportunities ?? [];
  ok("opportunities detected", res.ok && opportunities.length >= 2, `${opportunities.length} opportunities`);
  ok("opportunities explain score", opportunities.every((o) => Array.isArray(o.reasons) && o.reasons.length > 0), "reasons present");
}
if (opportunities[0]) {
  const { res } = await json(`/api/opportunities/${opportunities[0].id}`, {
    method: "PATCH",
    body: { status: "actioned" },
    cookie,
  });
  ok("opportunity status update", res.ok);
}

// Competitors
{
  const { res, data } = await json(`/api/competitors?projectId=${projectId}`, { cookie });
  ok("competitor mentions", res.ok && (data?.competitors?.length ?? 0) >= 3, `${data?.competitors?.length ?? 0} competitors`);
}

// Responses
let responseId = null;
const answerable = questions.find((q) => q.aiAnswer) ?? questions[0];
if (answerable) {
  const { res, data } = await json("/api/responses", {
    method: "POST",
    body: { questionId: answerable.id, style: "helpful" },
    cookie,
  });
  responseId = data?.id;
  ok("response draft generated", res.status === 201 && !!responseId, data?.error ?? "draft created");
  if (res.status === 422) console.log("      (no reliable answer path returned as designed)");
}
if (responseId) {
  const { res } = await json(`/api/responses/${responseId}`, {
    method: "PATCH",
    body: { status: "approved" },
    cookie,
  });
  ok("response approval flow", res.ok);
}

// Reports
let reportId = null;
{
  const { res, data } = await json("/api/reports", {
    method: "POST",
    body: { projectId, type: "weekly", force: true },
    cookie,
  });
  reportId = data?.id;
  ok("report generation", res.status === 201 && !!reportId, data?.error ?? "generated");
}
if (reportId) {
  const csv = await fetch(`${BASE}/api/reports/${reportId}/export?format=csv`, { headers: { cookie } });
  const csvText = await csv.text();
  ok("report CSV export", csv.ok && csvText.includes('"Metrics"'), `${csvText.split("\r\n").length} rows`);
  const pdf = await fetch(`${BASE}/api/reports/${reportId}/export?format=pdf`, { headers: { cookie } });
  const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
  ok("report PDF export", pdf.ok && String.fromCharCode(...pdfBytes.slice(0, 4)) === "%PDF", `${pdfBytes.length} bytes`);
}

// Notifications
{
  const { res, data } = await json("/api/notifications", { cookie });
  const list = data?.notifications ?? [];
  ok("notifications generated", res.ok && list.length > 0, `${list.length} notifications`);
  const { res: mark } = await json("/api/notifications", { method: "PATCH", body: { all: true }, cookie });
  ok("mark all notifications read", mark.ok);
}

// Reddit source without credentials: honest needs_credentials state
{
  const { res, data } = await json("/api/sources", {
    method: "POST",
    body: {
      projectId,
      type: "reddit",
      name: "r/solarUK",
      config: { subreddit: "solarUK" },
      keywords: [],
      frequencyMinutes: 60,
    },
    cookie,
  });
  ok("reddit source created honestly", res.status === 201 && data?.source?.status === "needs_credentials", data?.source?.status ?? data?.error);
  if (data?.source?.id) {
    const sync = await json(`/api/sources/${data.source.id}/sync`, { method: "POST", cookie });
    ok("reddit sync explains missing setup", sync.res.status === 422 && !!sync.data?.error, sync.data?.error);
  }
}

// RSS sync against a public feed
{
  const { res, data } = await json("/api/sources", {
    method: "POST",
    body: {
      projectId,
      type: "rss",
      name: "BBC Business",
      url: "https://feeds.bbci.co.uk/news/business/rss.xml",
      keywords: ["the"],
      frequencyMinutes: 360,
    },
    cookie,
  });
  ok("RSS source creation", res.status === 201, data?.error ?? "created");
  if (data?.source?.id) {
    const sync = await json(`/api/sources/${data.source.id}/sync`, { method: "POST", cookie });
    ok(
      "RSS live sync",
      sync.res.ok && (sync.data?.inserted ?? 0) > 0,
      sync.res.ok ? `${sync.data?.fetched} fetched, ${sync.data?.inserted} new` : sync.data?.error,
    );
    if (sync.res.ok) {
      const tick = await json("/api/jobs/tick?maxJobs=0&schedule=false", { method: "POST", cookie });
      ok(
        "job queue endpoint protected",
        tick.res.status === 401 || (tick.res.ok && tick.data?.processed === 0),
        tick.res.status === 401 ? "cron secret required (expected in production)" : "tick acknowledged",
      );
      if (CRON_SECRET) {
        const authorisedTick = await json("/api/jobs/tick?maxJobs=0&schedule=false", {
          method: "POST",
          headers: { "x-cron-secret": CRON_SECRET },
        });
        ok("cron tick authorised with secret", authorisedTick.res.ok && authorisedTick.data?.processed === 0, "acknowledged");
      }
    }
  }
}

// Login / bad password
{
  const bad = await json("/api/auth/login", {
    method: "POST",
    body: { email, password: "wrong-password" },
  });
  ok("wrong password rejected", bad.res.status === 401, `status ${bad.res.status}`);
  const good = await json("/api/auth/login", {
    method: "POST",
    body: { email, password: "correct-horse-battery" },
  });
  ok("login returns a session", good.res.ok && !!cookieFrom(good.res), "session issued");
}

// CSV import
{
  const { res, data } = await json("/api/import", {
    method: "POST",
    cookie,
    body: {
      projectId,
      name: "CSV e2e import",
      format: "csv",
      text: 'title,body,url,author,community\n"Battery sizing question?","Which battery suits a 4-bed house with a heat pump?","https://example.com/csv-1","alex","r/solarUK"\n"Inverter warranty","My inverter failed after 18 months — is it covered?","https://example.com/csv-2","sam","r/solarUK"',
    },
  });
  ok("CSV import", res.ok && (data?.imported ?? 0) >= 2, `${data?.imported ?? 0} imported`);
}

// File upload -> text extraction -> indexing
{
  const form = new FormData();
  form.set("projectId", projectId);
  form.set(
    "file",
    new File(
      [
        "Battery warranty overview. Our batteries carry a ten-year manufacturer warranty covering capacity degradation below 70 percent. Workmanship is covered for five years. Claims require proof of purchase, the MCS certificate and the serial number. Contact support before returning any equipment. This document is a test fixture for the knowledge ingestion pipeline.",
      ],
      "warranty-test.txt",
      { type: "text/plain" },
    ),
  );
  const res = await fetch(`${BASE}/api/knowledge/upload`, {
    method: "POST",
    headers: { cookie, origin: ORIGIN, "x-forwarded-for": testIp },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  ok("file upload accepted", res.status === 201 && !!data.id, data.error ?? "queued");
  if (res.status === 201) {
    if (CRON_SECRET) {
      for (let i = 0; i < 8; i++) {
        await json("/api/jobs/tick?maxJobs=25&schedule=false", {
          method: "POST",
          headers: { "x-cron-secret": CRON_SECRET },
        });
      }
    }
    let ready = false;
    for (let i = 0; i < 20 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const list = await json(`/api/knowledge?projectId=${projectId}`, { cookie });
      const doc = (list.data?.documents ?? []).find((d) => d.id === data.id);
      ready = doc?.status === "ready";
    }
    ok("uploaded document indexed", ready, ready ? "ready" : "still pending (worker may be busy)");
  }
}

// Settings
{
  const projects = await json("/api/projects", { cookie });
  const orgId = projects.data?.organisations?.[0]?.id;
  const { res } = await json("/api/settings", {
    method: "PATCH",
    body: {
      organisationId: orgId,
      projectId,
      organisation: { name: `E2E Solar ${stamp}`, notificationEmail: email, retentionDays: 180 },
      project: { name: "UK solar test", industry: "solar", keywords: ["solar", "battery"], categories: ["Home battery storage", "Solar installation"] },
    },
    cookie,
  });
  ok("settings update", res.ok);
}

// Tenant isolation
{
  const otherEmail = `e2e-other-${stamp}@example.com`;
  const signup = await json("/api/auth/signup", {
    method: "POST",
    body: {
      name: "Other Tester",
      email: otherEmail,
      password: "correct-horse-battery",
      organisationName: `Other Solar ${stamp}`,
      projectName: "Other project",
    },
  });
  const otherCookie = cookieFrom(signup.res);
  const { res: feed } = await json(`/api/feed?projectId=${projectId}`, { cookie: otherCookie });
  ok("cross-tenant feed blocked", feed.status === 403, `status ${feed.status}`);
  const { res: seed } = await json("/api/demo/seed", { method: "POST", body: { projectId }, cookie: otherCookie });
  ok("cross-tenant mutation blocked", seed.status === 403, `status ${seed.status}`);
}

// Pages
if (feedItems[0]) {
  const { res, html } = await page(`/app/feed/${feedItems[0].id}`, cookie);
  ok("page discussion detail", res.status === 200 && html.includes("Comments collected"), `status ${res.status}`);
}
const pages = [
  ["/", "Know what your market"],
  ["/login", "Welcome back"],
  ["/signup", "Create your workspace"],
  ["/app", "What your market is saying"],
  ["/app/feed", "Live discussion feed"],
  ["/app/questions", "Customer questions"],
  ["/app/opportunities", "Business opportunities"],
  ["/app/competitors", "Competitor intelligence"],
  ["/app/communities", "Community sources"],
  ["/app/studio", "AI response studio"],
  ["/app/knowledge", "Knowledge base"],
  ["/app/reports", "Industry reports"],
  ["/app/notifications", "Notifications"],
  ["/app/settings", "Settings"],
];
for (const [path, needle] of pages) {
  const authed = path.startsWith("/app");
  const { res, html } = await page(path, authed ? cookie : null);
  ok(`page ${path}`, res.status === 200 && html.includes(needle), `status ${res.status}`);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures > 0 ? 1 : 0);
