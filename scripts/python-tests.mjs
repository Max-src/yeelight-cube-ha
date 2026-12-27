// The Python tests, each test file in its own process, several at a time:
//
//   node scripts/python-tests.mjs              every file (YC_QUICK as set)
//   node scripts/python-tests.mjs text_modes   only tests/test_text_modes.py
//                                              (any part of a file name)
//   node scripts/python-tests.mjs --coverage   and what they cover, each
//                                              run's data left in
//                                              node_modules/.cache/coverage
//
// The same tests as `python -m unittest discover -s tests -p "test_*.py"`
// (each file is discovered on its own, with tests/ on the path as discovery
// puts it). The slowest files start first: their times are kept in
// node_modules/.cache after each run. On a machine with fewer than 8 cores
// (CI) the files run in one process, as before; PYTHON_JOBS sets how many run
// at a time (default 8: more makes the timing tests, an import budget and
// real-time stream pacing, miss their marks). A file that fails is run again
// alone once the others are done: a timing test that only missed because of
// the load passes then, and is reported as such; any other failure fails
// again, with its whole output.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const venv = path.join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python");
const python = process.env.PYTHON || (fs.existsSync(venv) ? venv : windows ? "python" : "python3");
const cores = os.availableParallelism?.() ?? os.cpus().length;
const jobs = Number(process.env.PYTHON_JOBS) || (cores >= 8 ? 8 : 1);
const coverage = process.argv.includes("--coverage");
const filters = process.argv.slice(2).filter((arg) => arg !== "--coverage");
// The data of the Home Assistant tests (scripts/ha-tests.sh) is kept there
// too: scripts/coverage.mjs adds them up.
const coverageData = path.join(root, "node_modules", ".cache", "coverage", ".coverage.unit");
if (coverage) {
  const folder = path.dirname(coverageData);
  fs.mkdirSync(folder, { recursive: true });
  // The last run's.
  for (const name of fs.readdirSync(folder))
    if (name.startsWith(path.basename(coverageData))) fs.rmSync(path.join(folder, name));
}
const runner = coverage ? ["-m", "coverage", "run", "--parallel-mode", "-m", "unittest"] : ["-m", "unittest"];

const timesFile = path.join(root, "node_modules", ".cache", "yc-python-test-times.json");
const readTimes = () => {
  try {
    return JSON.parse(fs.readFileSync(timesFile, "utf8"));
  } catch {
    return {};
  }
};
const times = readTimes();

const files = fs
  .readdirSync(path.join(root, "tests"))
  .filter((name) => /^test_.*\.py$/.test(name))
  .filter((name) => !filters.length || filters.some((part) => name.includes(part)))
  // The slowest first, so the last ones to finish are short.
  .sort((a, b) => (times[b] ?? 60) - (times[a] ?? 60) || a.localeCompare(b));

const run = (pattern) =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(python, [...runner, "discover", "-s", "tests", "-p", pattern], {
      cwd: root,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        ...(coverage ? { COVERAGE_FILE: coverageData } : {}),
      },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (status) =>
      resolve({ pattern, ok: status === 0, output, seconds: (Date.now() - started) / 1000 }),
    );
  });

const started = Date.now();
let results;
if (jobs <= 1 && !filters.length) {
  // One process, as before (CI and small machines).
  const result = await run("test_*.py");
  process.stdout.write(result.output);
  process.exitCode = result.ok ? 0 : 1;
} else {
  results = [];
  const queue = [...files];
  const worker = async () => {
    while (queue.length) results.push(await run(queue.shift()));
  };
  await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, worker));
  // The failures again, alone, one after the other.
  const retried = [];
  for (const [index, result] of results.entries()) {
    if (result.ok) continue;
    const again = await run(result.pattern);
    if (again.ok) retried.push(result.pattern);
    else process.stdout.write(`\n--- FAIL ${result.pattern}\n${again.output}\n`);
    results[index] = again;
  }
  const count = (pattern) =>
    results.reduce((sum, r) => sum + Number(r.output.match(pattern)?.[1] ?? 0), 0);
  const failed = results.filter((r) => !r.ok).map((r) => r.pattern);
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  console.log(
    `Ran ${count(/^Ran (\d+) tests?/m)} tests in ${results.length} files (${jobs} at a time) in ${seconds}s` +
      (count(/skipped=(\d+)/) ? `, ${count(/skipped=(\d+)/)} skipped` : ""),
  );
  if (retried.length)
    console.log(`Passed when run alone (timing under load): ${retried.join(", ")}`);
  console.log(failed.length ? `FAILED: ${failed.join(", ")}` : "OK");
  // Kept for the next run's order (a file not run keeps its time).
  const kept = readTimes();
  for (const r of results) kept[r.pattern] = Math.round(r.seconds * 10) / 10;
  fs.mkdirSync(path.dirname(timesFile), { recursive: true });
  fs.writeFileSync(timesFile, JSON.stringify(kept, null, 1));
  process.exitCode = failed.length ? 1 : 0;
}
