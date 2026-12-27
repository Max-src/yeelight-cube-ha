// What the Python tests cover, all of them together: the unit tests (tests/)
// and the ones inside Home Assistant (tests/ha). Quality scale: test-coverage.
//
//   npm run test:coverage              runs both, then reports
//   node scripts/coverage.mjs --report only reports: what the last runs of
//                                      `python-tests.mjs --coverage` and
//                                      `ha-tests.sh` left (CI, npm run check)
//
// Fails below MINIMUM: raise it when the coverage goes up, never lower it to
// let a change without tests through.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MINIMUM = 95.1; // the rule: above 95%

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const venv = path.join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python");
const python = process.env.PYTHON || (fs.existsSync(venv) ? venv : windows ? "python" : "python3");
// Each run's data: .coverage.unit* and .coverage.ha.
const folder = path.join(root, "node_modules", ".cache", "coverage");

const run = (command, args, env = {}) =>
  spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } }).status === 0;
const need = (ok, what) => {
  if (ok) return;
  console.error(`Coverage: ${what}`);
  process.exit(1);
};

if (!process.argv.includes("--report")) {
  need(run(process.execPath, ["scripts/python-tests.mjs", "--coverage"]), "the Python tests failed");
  // Home Assistant runs on Linux only: through WSL on Windows.
  const [command, ...before] = windows ? ["wsl", "-e", "bash"] : ["bash"];
  need(run(command, [...before, "scripts/ha-tests.sh"]), "the Home Assistant tests failed");
}

const runs = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
for (const [kind, how] of [
  ["unit", "node scripts/python-tests.mjs --coverage"],
  ["ha", "bash scripts/ha-tests.sh"],
])
  need(runs.some((name) => name.startsWith(`.coverage.${kind}`)), `no data of the ${kind} tests (${how})`);

// Beside the folder, not in it: `coverage report` would take in, and remove,
// the runs next to its file.
const data = { COVERAGE_FILE: path.join(path.dirname(folder), ".coverage") };
need(run(python, ["-m", "coverage", "combine", "--quiet", "--keep", folder], data), "could not add the runs up");
need(
  run(python, ["-m", "coverage", "report", "--skip-covered", `--fail-under=${MINIMUM}`], data),
  `below ${MINIMUM}% (--show-missing lists the lines: python -m coverage report -m)`,
);
