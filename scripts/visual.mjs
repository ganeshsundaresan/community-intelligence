import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = "http://localhost:3000";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const stamp = Date.now();
const email = `visual-${stamp}@example.com`;
const ip = `10.${(stamp % 200) + 1}.${(stamp % 250) + 1}.${(stamp % 250) + 1}`;

mkdirSync(".screenshots", { recursive: true });

async function api(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      origin: BASE,
      "x-forwarded-for": ip,
      ...(options.headers ?? {}),
    },
  });
  return res;
}

const signup = await api("/api/auth/signup", {
  method: "POST",
  body: JSON.stringify({
    name: "Visual Tester",
    email,
    password: "correct-horse-battery",
    organisationName: `Visual Solar ${stamp}`,
    projectName: "UK solar market",
  }),
});
const setCookies = signup.headers.getSetCookie?.() ?? [];
const sessionCookie = setCookies.find((c) => c.startsWith("ci_session="))?.split(";")[0];
if (!sessionCookie) throw new Error("Signup failed: " + (await signup.text()));

const projectsRes = await api("/api/projects", { headers: { cookie: sessionCookie } });
const { projects } = await projectsRes.json();
const projectId = projects[0].id;
const seed = await api("/api/demo/seed", {
  method: "POST",
  headers: { cookie: sessionCookie },
  body: JSON.stringify({ projectId }),
});
if (!seed.ok) throw new Error("Seed failed: " + (await seed.text()));

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const [name, value] = sessionCookie.split("=");
await context.addCookies([{ name, value, url: BASE }]);

const consoleErrors = [];
const pageErrors = [];
const results = [];

const pages = [
  ["/app", "overview"],
  ["/app/feed", "feed"],
  ["/app/questions", "questions"],
  ["/app/opportunities", "opportunities"],
  ["/app/competitors", "competitors"],
  ["/app/communities", "communities"],
  ["/app/studio", "studio"],
  ["/app/knowledge", "knowledge"],
  ["/app/reports", "reports"],
  ["/app/notifications", "notifications"],
  ["/app/settings", "settings"],
];

for (const [path, slug] of pages) {
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push({ path, text: msg.text().slice(0, 300) });
  });
  page.on("pageerror", (err) => pageErrors.push({ path, text: err.message.slice(0, 300) }));
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.screenshot({ path: `.screenshots/${slug}-desktop.png`, fullPage: false });
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    title: document.title,
    h1: document.querySelector("h1")?.textContent ?? "",
  }));
  results.push({ path, status: res?.status(), ...metrics });
  await page.close();
}

// Mobile pass
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await mobile.addCookies([{ name, value, url: BASE }]);
for (const [path, slug] of [["/app", "overview"], ["/app/questions", "questions"], ["/app/studio", "studio"]]) {
  const page = await mobile.newPage();
  page.on("pageerror", (err) => pageErrors.push({ path: `mobile ${path}`, text: err.message.slice(0, 300) }));
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.screenshot({ path: `.screenshots/${slug}-mobile.png`, fullPage: false });
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  results.push({ path: `mobile ${path}`, status: res?.status(), ...metrics });
  await page.close();
}

// Public pages
for (const [path, slug] of [["/", "landing"], ["/login", "login"], ["/signup", "signup"]]) {
  const page = await browser.newPage();
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.screenshot({ path: `.screenshots/${slug}-desktop.png`, fullPage: false });
  results.push({ path, status: res?.status(), title: await page.title() });
  await page.close();
}

// Mobile public pages
const mobilePublic = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
for (const [path, slug] of [["/", "landing"], ["/signup", "signup"]]) {
  const page = await mobilePublic.newPage();
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.screenshot({ path: `.screenshots/${slug}-mobile.png`, fullPage: false });
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  results.push({ path: `mobile ${path}`, status: res?.status(), ...metrics });
  await page.close();
}

await browser.close();

const report = { results, consoleErrors, pageErrors };
writeFileSync(".screenshots/report.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
const overflow = results.filter((r) => r.scrollWidth && r.clientWidth && r.scrollWidth > r.clientWidth + 1);
console.log(`\nOverflow issues: ${overflow.length}`);
console.log(`Console errors: ${consoleErrors.length}; page errors: ${pageErrors.length}`);
