// Entry point: reads the inputs, waits for the verdict, writes outputs and the job summary.
import { appendFileSync } from "node:fs";
import { readInputs, shouldFail, summary, waitForVerdict } from "./check.mjs";

const write = (file, text) => file && appendFileSync(file, text);
const output = (k, v) => write(process.env.GITHUB_OUTPUT, `${k}<<__FH__\n${v}\n__FH__\n`);

try {
  const i = readInputs(process.env);
  process.stdout.write(`::add-mask::${i.apiKey}\n`);
  const out = await waitForVerdict(i, { fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now, log: (m) => console.log(m) });
  const r = out.result;
  output("status", r?.status ?? "not_seen");
  output("final", String(r?.final ?? false));
  output("headline", r?.headline ?? "");
  output("link", r?.link ?? "");
  write(process.env.GITHUB_STEP_SUMMARY, summary(i, out));
  if (out.timedOut) console.log(`::warning::No ${i.wait === "final" ? "final " : ""}verdict for ${i.service} within the time limit.`);
  if (shouldFail(i, out)) {
    console.log(`::error::${r.headline}`);
    process.exitCode = 1;
  }
} catch (e) {
  console.log(`::error::${e.message}`);
  process.exitCode = 1;
}
