const BASE = "http://localhost:3000";
const email = process.env.TEST_EMAIL;
const ip = "10.99.88.77";

async function call(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      origin: BASE,
      "x-forwarded-for": ip,
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { res, data };
}

const login = await call("/api/auth/login", {
  method: "POST",
  body: { email, password: "correct-horse-battery" },
});
if (!login.res.ok) {
  console.log("login failed", login.data);
  process.exit(1);
}
const cookie = (login.res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("ci_session="))?.split(";")[0];
const projects = await call("/api/projects", { cookie });
const projectId = projects.data.projects[0].id;

const questions = await call(`/api/questions?projectId=${projectId}`, { cookie });
console.log("questions:", questions.data.questions.map((q) => q.text));

const q = questions.data.questions.find((x) => x.text.includes("battery add to the price")) ?? questions.data.questions[0];
console.log("regenerating answer for:", q.text);
const answer = await call(`/api/questions/${q.id}/answer`, { method: "POST", cookie });
console.log("answer status:", answer.res.status);
console.log("answer:", JSON.stringify(answer.data, null, 2).slice(0, 1500));

const draft = await call("/api/responses", {
  method: "POST",
  cookie,
  body: { questionId: q.id, style: "helpful" },
});
console.log("draft status:", draft.res.status);
console.log("draft:", JSON.stringify(draft.data, null, 2).slice(0, 2000));
