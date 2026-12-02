import { USER_AGENT, fetchWithTimeout } from "./urls";

function ruleMatches(path: string, rule: string): boolean {
  if (!rule) return false;
  const clean = rule.replace(/\*$/, "");
  return path.startsWith(clean) || rule === "/";
}

/**
 * Minimal robots.txt check for knowledge-base URLs you ask us to index.
 * Fails open only when robots.txt is unreachable; explicit disallow wins.
 */
export async function robotsAllows(target: URL): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      `${target.origin}/robots.txt`,
      { headers: { accept: "text/plain" } },
      8000,
    );
    if (!res.ok) return true;
    const text = await res.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const disallow: string[] = [];
    const allow: string[] = [];
    let inGroup = false;
    let groupApplies = false;

    for (const line of lines) {
      if (!line || line.startsWith("#")) {
        inGroup = false;
        groupApplies = false;
        continue;
      }
      const [rawKey, ...rest] = line.split(":");
      const key = rawKey.trim().toLowerCase();
      const value = rest.join(":").trim();
      if (key === "user-agent") {
        if (!inGroup) {
          inGroup = true;
          groupApplies = false;
        }
        if (value === "*" || USER_AGENT.toLowerCase().includes(value.toLowerCase())) {
          groupApplies = true;
        }
        continue;
      }
      if (!groupApplies) continue;
      if (key === "disallow") disallow.push(value);
      if (key === "allow") allow.push(value);
    }
    const path = target.pathname || "/";
    const blocked = disallow.some((rule) => ruleMatches(path, rule));
    const permitted = allow.some((rule) => ruleMatches(path, rule));
    return permitted || !blocked;
  } catch {
    return true;
  }
}
