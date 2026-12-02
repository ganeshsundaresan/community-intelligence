import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const stamp = Date.now();
const email = `overflow-${stamp}@example.com`;
const ip = `10.${(stamp % 200) + 1}.${(stamp % 250) + 1}.9`;

async function api(path, options = {}) {
  return fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      origin: BASE,
      "x-forwarded-for": ip,
      ...(options.headers ?? {}),
    },
  });
}

const signup = await api("/api/auth/signup", {
  method: "POST",
  body: JSON.stringify({
    name: "Overflow Tester",
    email,
    password: "correct-horse-battery",
    organisationName: `Overflow ${stamp}`,
    projectName: "UK solar market",
  }),
});
const cookie = (signup.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("ci_session="))?.split(";")[0];
const projects = await (await api("/api/projects", { headers: { cookie } })).json();
await api("/api/demo/seed", {
  method: "POST",
  headers: { cookie },
  body: JSON.stringify({ projectId: projects.projects[0].id }),
});

const [name, value] = cookie.split("=");
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.addCookies([{ name, value, url: BASE }]);
const page = await context.newPage();
await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });

const offenders = await page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const out = [];
  for (const el of document.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > vw + 1 || r.right > vw + 1) {
      out.push({
        tag: el.tagName,
        cls: (el.getAttribute("class") ?? "").slice(0, 140),
        width: Math.round(r.width),
        right: Math.round(r.right),
        text: (el.textContent ?? "").replace(/\s+/g, " ").slice(0, 120),
      });
    }
  }
  return { vw, scrollWidth: document.documentElement.scrollWidth, offenders: out.slice(0, 40) };
});
console.log(JSON.stringify(offenders, null, 2));
await browser.close();
