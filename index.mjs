// Entry point: reads the inputs, waits for the verdict, writes outputs and the job summary.
import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { commandText, oneLine, outputEntry, readInputs, shouldFail, summary, waitForVerdict } from "./check.mjs";

const write = (file, text) => file && appendFileSync(file, text);
// What Flowhawk answers holds text from telemetry (a service's version, an error's message), so an output is one line
// behind a delimiter nobody can guess, and nothing printed can start a workflow command.
const output = (k, v) => write(process.env.GITHUB_OUTPUT, outputEntry(k, v, `fh_${randomUUID()}`));

try {
  const i = readInputs(process.env);
  process.stdout.write(`::add-mask::${i.apiKey}\n`);
  const out = await waitForVerdict(i, { fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now, log: (m) => console.log(oneLine(m)) });
  const r = out.result;
  output("status", r?.status ?? "not_seen");
  output("final", String(r?.final ?? false));
  output("headline", r?.headline ?? "");
  output("link", r?.link ?? "");
  write(process.env.GITHUB_STEP_SUMMARY, summary(i, out));
  if (out.timedOut) console.log(`::warning::${commandText(`No ${i.wait === "final" ? "final " : ""}verdict for ${i.service} within the time limit.`)}`);
  if (shouldFail(i, out)) {
    console.log(`::error::${commandText(r.headline)}`);
    process.exitCode = 1;
  }
} catch (e) {
  console.log(`::error::${commandText(e.message)}`);
  process.exitCode = 1;
}
