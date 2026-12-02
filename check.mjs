// The deploy check's logic, with the network and clock passed in, so it can be tested without either.
// GET /api/deploys/check answers like the check_release MCP tool: a verdict (status, final, headline, evidence,
// link), or a 404 while the deploy hasn't been seen (the new version hasn't sent traffic yet).

export const STATUS_LABEL = {
  healthy: "Healthy",
  regressed: "Regressed",
  no_data: "Not enough traffic",
  superseded: "Replaced quickly",
  too_early: "Too early to tell",
  not_seen: "Not seen yet",
};

/** The action's inputs from the environment GitHub sets (INPUT_API-KEY and so on). Throws on a missing or bad one. */
export function readInputs(env) {
  const get = (name) => (env[`INPUT_${name.toUpperCase()}`] ?? env[`INPUT_${name.toUpperCase().replace(/-/g, "_")}`] ?? "").trim();
  const apiKey = get("api-key");
  const service = get("service");
  if (!apiKey) throw new Error("api-key is empty. Create a REST API key with the viewer role in Flowhawk (Settings > API keys) and pass it from a secret.");
  if (!service) throw new Error("service is empty. Give the service name your app reports as service.name.");
  const wait = get("wait") || "first";
  if (wait !== "first" && wait !== "final") throw new Error(`wait must be first or final, not ${wait}.`);
  const timeout = Number(get("timeout-minutes") || "20");
  if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 360) throw new Error("timeout-minutes must be a number of minutes between 1 and 360.");
  const apiUrl = (get("api-url") || "https://api.flowhawk.dev").replace(/\/+$/, "");
  if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(apiUrl)) throw new Error("api-url must start with https://, so the key is never sent in the clear.");
  return { apiKey, service, version: get("version") || env.GITHUB_SHA || "", wait, timeoutMs: timeout * 60_000, failOnRegression: get("fail-on-regression") !== "false", apiUrl };
}

/** Whether a reading ends the wait. */
export function settled(r, wait) {
  if (!r || r.status === "too_early") return false;
  return wait === "first" ? true : r.final === true;
}

/** Polls until the verdict settles or time runs out. Returns { result, timedOut }. */
export async function waitForVerdict(i, { fetch, sleep, now, log, pollMs = 60_000 }) {
  const url = `${i.apiUrl}/api/deploys/check?${new URLSearchParams({ service: i.service, ...(i.version ? { version: i.version } : {}), minutes: "1440" })}`;
  const end = now() + i.timeoutMs;
  let last;
  for (;;) {
    const res = await fetch(url, { headers: { authorization: `Bearer ${i.apiKey}`, "user-agent": "flowhawk-deploy-check/1" } }).catch((e) => ({ networkError: e }));
    if (res.networkError) log(`Couldn't reach Flowhawk (${res.networkError.message}). Trying again.`);
    else if (res.status === 401 || res.status === 403) throw new Error("Flowhawk refused the API key. Check that it is a REST API key that hasn't been revoked.");
    else if (res.status === 404) log(`${i.service} ${short(i.version)} hasn't shown up yet: Flowhawk sees a deploy once the new version sends traffic.`);
    else if (res.ok) {
      last = await res.json();
      log(`${STATUS_LABEL[last.status] ?? last.status}${last.final ? "" : " (not final)"}: ${last.headline}`);
      if (settled(last, i.wait)) return { result: last, timedOut: false };
    } else log(`Flowhawk answered ${res.status}. Trying again.`);
    if (now() + pollMs > end) return { result: last, timedOut: true };
    await sleep(pollMs);
  }
}

export const short = (v) => (/^[0-9a-f]{12,}$/i.test(v ?? "") ? v.slice(0, 7) : v ?? "");

/** The job summary, in Markdown. */
export function summary(i, out) {
  const r = out.result;
  if (!r) return `### Flowhawk deploy check\n\n${i.service} ${short(i.version)} didn't show up in Flowhawk within the time limit, so there is no verdict. A deploy is seen once the new version sends traffic with its service.version.\n`;
  const lines = [`### Flowhawk deploy check: ${STATUS_LABEL[r.status] ?? r.status}${r.final ? "" : " (so far)"}`, "", r.headline, ""];
  for (const e of r.evidence ?? []) lines.push(`- ${e}`);
  if (r.evidence?.length) lines.push("");
  if (out.timedOut && !r.final) lines.push("The wait ran out before the verdict was final; the result above is the latest reading.", "");
  if (r.link) lines.push(`[Open in Flowhawk](${r.link})`, "");
  return lines.join("\n");
}

/** Whether the job should fail. */
export const shouldFail = (i, out) => i.failOnRegression && out.result?.status === "regressed";
