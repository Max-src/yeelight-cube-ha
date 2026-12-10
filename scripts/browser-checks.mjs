// The browser checks: the real cards in a browser against a fake Home
// Assistant backend. The one list of them, run by the Tests workflow
// (.github/workflows/tests.yaml), `npm run check` (scripts/check.mjs) and the
// Linux checks (scripts/linux-browser-checks.sh), so they cannot drift apart.
//
//   node scripts/browser-checks.mjs
//
// BROWSER_CHANNEL picks the browser (msedge, chromium); GALLERY_MS the
// gallery performance limit (tests/gallery-perf-browser.cjs).
//
// On a machine with 8 cores or more the suites run at the same time, each in
// its own browser, the card events split in CARD_EVENT_SHARDS (4) shards
// (tests/browser/harness.cjs checkShard); the gallery performance, which
// measures time, runs alone after them. Each suite's output is shown when it
// ends. Elsewhere (CI) they run one after the other, as before;
// BROWSER_JOBS=1 does the same anywhere.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SUITES = [
  ["card events", "tests/card-events-browser.cjs", { shards: true }],
  ["card sync", "tests/card-sync-browser.cjs"],
  ["card UI parity", "tests/card-ui-parity.cjs"],
  ["gallery canvas", "tests/matrix-surface-browser.cjs"],
  // Not on Linux yet: there its page is lost as the gallery is added
  // (Playwright's Chromium, no crash reported). GALLERY_PERF=1 runs it anyway.
  // It measures time: alone, after the others.
  ["gallery performance", "tests/gallery-perf-browser.cjs", { linux: false, alone: true }],
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const linux = process.platform === "linux" && process.env.GALLERY_PERF !== "1";
const cores = os.availableParallelism?.() ?? os.cpus().length;
const parallel = process.env.BROWSER_JOBS !== "1" && (Number(process.env.BROWSER_JOBS) > 1 || cores >= 8);
const shards = parallel ? Number(process.env.CARD_EVENT_SHARDS) || 4 : 1;

// One suite (or shard): its output shown as it comes when alone, kept and
// shown at its end when several run.
const runSuite = (name, file, env, quiet) =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [file], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: quiet ? "pipe" : "inherit",
    });
    let output = "";
    child.stdout?.on("data", (chunk) => (output += chunk));
    child.stderr?.on("data", (chunk) => (output += chunk));
    child.on("close", (status) => {
      if (quiet) console.log(`\n--- Browser: ${name}\n${output.trimEnd()}`);
      resolve([name, status === 0, ((Date.now() - started) / 1000).toFixed(0)]);
    });
    if (!quiet) console.log(`\n--- Browser: ${name}`);
  });

const results = [];
const together = [];
const after = [];
for (const [name, file, options = {}] of SUITES) {
  if (linux && options.linux === false) {
    console.log(`\n--- Browser: ${name}: skipped on Linux`);
    results.push([name, null, "0"]);
    continue;
  }
  if (options.shards && shards > 1)
    for (let index = 1; index <= shards; index++)
      together.push([`${name} ${index}/${shards}`, file, { YC_CHECK_SHARD: `${index}/${shards}` }]);
  else (options.alone ? after : together).push([name, file, {}]);
}
const started = Date.now();
if (parallel) results.push(...(await Promise.all(together.map((suite) => runSuite(...suite, true)))));
else for (const suite of together) results.push(await runSuite(...suite, false));
for (const suite of after) results.push(await runSuite(...suite, false));
console.log("");
const label = (ok) => (ok === null ? "SKIP" : ok ? "PASS" : "FAIL");
for (const [name, ok, seconds] of results)
  console.log(`${label(ok)}  browser: ${name} (${seconds}s)`);
if (parallel)
  console.log(`(${together.length} at a time, then ${after.length} alone: ${((Date.now() - started) / 1000).toFixed(0)}s in all)`);
process.exitCode = results.some(([, ok]) => ok === false) ? 1 : 0;
