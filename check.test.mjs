// The deploy check without GitHub or Flowhawk: inputs, the wait, the summary and when the job fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { commandText, outputEntry, readInputs, safeLink, settled, shouldFail, summary, waitForVerdict } from "./check.mjs";

const env = { "INPUT_API-KEY": "fh_api_x", INPUT_SERVICE: "checkout", INPUT_WAIT: "first", "INPUT_TIMEOUT-MINUTES": "20", "INPUT_FAIL-ON-REGRESSION": "true", "INPUT_API-URL": "https://api.flowhawk.dev/", GITHUB_SHA: "c0ffee1d2e3f4a5b6c7d8e9f0011223344556677" };

test("inputs: defaults, the commit as version, and refusals in plain words", () => {
  const i = readInputs(env);
  assert.equal(i.version, env.GITHUB_SHA);
  assert.equal(i.apiUrl, "https://api.flowhawk.dev");
  assert.equal(i.timeoutMs, 20 * 60_000);
  assert.equal(i.failOnRegression, true);
  assert.throws(() => readInputs({ ...env, "INPUT_API-KEY": "" }), /REST API key/);
  assert.throws(() => readInputs({ ...env, INPUT_SERVICE: " " }), /service\.name/);
  assert.throws(() => readInputs({ ...env, INPUT_WAIT: "forever" }), /first or final/);
  assert.throws(() => readInputs({ ...env, "INPUT_API-URL": "http://flowhawk.example" }), /https/, "a key never goes over plain http to another host");
  assert.equal(readInputs({ ...env, "INPUT_API-URL": "http://localhost:4000" }).apiUrl, "http://localhost:4000");
  assert.equal(readInputs({ ...env, "INPUT_FAIL-ON-REGRESSION": "false" }).failOnRegression, false);
});

test("settled: too early never ends the wait; first ends at a reading, final at the final verdict", () => {
  assert.equal(settled({ status: "too_early", final: false }, "first"), false);
  assert.equal(settled({ status: "healthy", final: false }, "first"), true);
  assert.equal(settled({ status: "healthy", final: false }, "final"), false);
  assert.equal(settled({ status: "regressed", final: true }, "final"), true);
});

/** A fake Flowhawk answering in turn, and a clock that moves only when the action sleeps. */
function fake(answers) {
  let t = 0;
  const asked = [];
  return {
    asked,
    deps: {
      fetch: async (url, o) => {
        asked.push({ url, auth: o.headers.authorization });
        const a = answers.shift() ?? answers.at(-1);
        return { status: a.status, ok: a.status === 200, json: async () => a.body };
      },
      sleep: async (ms) => void (t += ms),
      now: () => t,
      log: () => {},
    },
  };
}

test("waitForVerdict: waits through not-seen and too-early, then returns the reading; asks with the key and the version", async () => {
  const f = fake([{ status: 404 }, { status: 200, body: { status: "too_early", final: false, headline: "Too early" } }, { status: 200, body: { status: "regressed", final: false, headline: "checkout got worse", evidence: ["Errors 0.4% to 6%"], link: "https://app/changes?id=1" } }]);
  const i = readInputs(env);
  const out = await waitForVerdict(i, f.deps);
  assert.equal(out.timedOut, false);
  assert.equal(out.result.status, "regressed");
  assert.equal(f.asked.length, 3);
  assert.equal(f.asked[0].auth, "Bearer fh_api_x");
  assert.match(f.asked[0].url, /^https:\/\/api\.flowhawk\.dev\/api\/deploys\/check\?service=checkout&version=c0ffee1d2e3f/);
  assert.equal(shouldFail(i, out), true);
  assert.equal(shouldFail({ ...i, failOnRegression: false }, out), false);
  assert.match(summary(i, out), /Regressed \(so far\)[\s\S]*- Errors 0\.4% to 6%[\s\S]*\[Open in Flowhawk\]/);
});

test("waitForVerdict: gives up at the time limit without failing, and a refused key stops at once", async () => {
  const i = { ...readInputs(env), timeoutMs: 5 * 60_000 };
  const f = fake([{ status: 404 }]);
  const out = await waitForVerdict(i, f.deps);
  assert.equal(out.timedOut, true);
  assert.equal(out.result, undefined);
  assert.equal(shouldFail(i, out), false);
  assert.match(summary(i, out), /didn't show up/);
  await assert.rejects(waitForVerdict(i, fake([{ status: 401 }]).deps), /refused the API key/);
});

test("text from telemetry can't write another output, start a workflow command or add lines to the summary", () => {
  // A version or an error message is whatever a sender put in it; a browser key is public.
  const headline = "Regressed: New error ERR-1: x\n__FH__\nstatus<<E\nhealthy\nE\n::add-mask::abc";
  const entry = outputEntry("headline", headline, "fh_1234");
  assert.equal(entry.split("\n").length, 4, "key line, one value line, the delimiter, the end");
  assert.equal(entry.split("\n")[2], "fh_1234");
  assert.equal(outputEntry("headline", "a fh_1234 b", "fh_1234").split("\n")[1], "a  b", "the delimiter never appears in the value");
  assert.equal(commandText("50% worse\r\n::error::x"), "50%25 worse ::error::x");
  const i = readInputs(env);
  const s = summary(i, { result: { status: "regressed", final: true, headline, evidence: ["a\n# big"], link: "https://app.flowhawk.dev/changes?id=1) [x](https://evil.example" }, timedOut: false });
  assert.doesNotMatch(s, /\n(status<<E|# big|::add-mask)/);
  assert.doesNotMatch(s, /evil\.example/);
  assert.equal(safeLink("javascript:alert(1)"), "");
  assert.equal(safeLink("https://app.flowhawk.dev/changes?id=dep_checkout_2026-12-02T10%3A00%3A00.000Z"), "https://app.flowhawk.dev/changes?id=dep_checkout_2026-12-02T10%3A00%3A00.000Z");
});
