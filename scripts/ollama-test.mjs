/* Verifies the real local-LLM path through the app (Ollama). */
const BASE = "http://localhost:3000";
const stamp = Date.now();
const email = `ollama-${stamp}@example.com`;
const ip = `10.${(stamp % 200) + 1}.${(stamp % 250) + 1}.77`;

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

const signup = await call("/api/auth/signup", {
  method: "POST",
  body: {
    name: "Ollama Tester",
    email,
    password: "correct-horse-battery",
    organisationName: `Ollama Solar ${stamp}`,
    projectName: "Local model test",
  },
});
const cookie = (signup.res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("ci_session="))?.split(";")[0];
const projects = await call("/api/projects", { cookie });
const projectId = projects.data.projects[0].id;

const importRes = await call("/api/import", {
  method: "POST",
  cookie,
  body: {
    projectId,
    name: "Ollama live test",
    format: "json",
    text: JSON.stringify([
      {
        title: "Looking for a solar installer in Leeds — battery quote advice",
        body: "We are looking for a reputable MCS installer in Leeds. We have a quote for 12 panels and a 5kWh battery at £11,400 and want a second opinion. How much should a battery add to the price? Is a GivEnergy battery a good choice compared with a Tesla Powerwall?",
        url: "https://example.com/ollama-test-thread",
        community: "r/solarUK",
      },
    ]),
  },
});
console.log("import:", importRes.res.status, importRes.data);

// Knowledge doc so a response can be grounded.
const kb = await call("/api/knowledge", {
  method: "POST",
  cookie,
  body: {
    projectId,
    sourceType: "manual",
    title: "Solar and battery pricing guidance",
    content:
      "A typical 4kWp solar system in the UK costs between £7,000 and £10,000 installed. Adding a 5kWh battery typically adds £3,000 to £5,000, and a 10kWh battery £5,000 to £8,000. Always obtain at least three quotes from MCS-certified installers. Battery choice depends on evening usage; LFP batteries usually carry a 10-year warranty. We do not publish fixed prices because every property differs.",
  },
});
console.log("knowledge:", kb.res.status, kb.data);

// Index the doc and analyse the discussion, allowing time for a CPU-only model.
const tick = await call("/api/jobs/tick?maxJobs=6&schedule=false", { method: "POST", cookie });
console.log("tick:", tick.res.status, tick.data);

await new Promise((r) => setTimeout(r, 2000));
const feed = await call(`/api/feed?projectId=${projectId}`, { cookie });
console.log("feed:", feed.data?.items?.map((i) => ({
  title: i.title,
  engine: i.aiEngine,
  category: i.category,
  sentiment: i.sentiment,
  score: i.opportunityScore,
  analysed: !!i.analysedAt,
})));

const questions = await call(`/api/questions?projectId=${projectId}`, { cookie });
console.log("questions:", questions.data?.questions?.map((q) => ({
  text: q.text,
  answer: q.aiAnswer ? q.aiAnswer.slice(0, 120) : null,
  noReliable: q.noReliableAnswer,
  sources: q.answerSources?.length,
})));

const answerable = questions.data?.questions?.find((q) => q.aiAnswer);
if (answerable) {
  const draft = await call("/api/responses", {
    method: "POST",
    cookie,
    body: { questionId: answerable.id, style: "helpful" },
  });
  console.log("draft:", draft.res.status, draft.data?.error ?? (draft.data?.content ?? "").slice(0, 400));
}
