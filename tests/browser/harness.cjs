// The real-browser checks' shared harness: the repository served over HTTP
// (the checks' pages import the cards from it), the browser, and the run of
// a check's section files.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = path.resolve(__dirname, "..", "..");
const TYPES = { ".js": "text/javascript", ".html": "text/html" };

/** The repository on a free local port (resolves once it listens). */
async function serveRepository() {
  const server = http.createServer(async (request, response) => {
    const file = path.resolve(
      root,
      `.${decodeURIComponent(new URL(request.url, "http://localhost").pathname)}`,
    );
    if (!file.startsWith(root + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const data = await fs.promises.readFile(file);
      response.setHeader("Content-Type", TYPES[path.extname(file)] || "text/plain");
      response.end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/**
 * No native color chooser in a check's page: a headless browser cannot show
 * it, and one left open makes Chromium close the page a moment later, in a
 * later check ("Execution context was destroyed"). showPicker only records
 * the input's type (window.__pickersShown), and a click on a color input
 * keeps its handlers but not the chooser. The checks set the picked color
 * themselves (a change or cancel event on the input).
 */
function noNativePickers() {
  const proto = HTMLInputElement.prototype;
  if (proto.__noNativePickers) return;
  Object.defineProperty(proto, "__noNativePickers", { value: true });
  proto.showPicker = function showPicker() {
    (window.__pickersShown ||= []).push(this.type);
  };
  document.addEventListener(
    "click",
    (event) => {
      const input = event.composedPath()[0];
      if (input instanceof HTMLInputElement && input.type === "color") event.preventDefault();
    },
    true,
  );
}

/** Every page of `browser` (its own contexts' too) gets noNativePickers. */
function withoutNativePickers(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await context.addInitScript(noNativePickers);
    return context;
  };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    await page.addInitScript(noNativePickers);
    return page;
  };
  return browser;
}

/** Edge by default; BROWSER_CHANNEL=chromium on Linux and CI. */
const launchBrowser = async () =>
  withoutNativePickers(
    await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || "msedge",
      headless: true,
    }),
  );

/**
 * The shard of the section files a run takes (YC_CHECK_SHARD="2/4": the
 * second of four, scripts/browser-checks.mjs), or null for all of them. The
 * first file (the page) and the last (its summary: no page error) are in
 * every shard; the others are dealt out in turn.
 */
function checkShard() {
  const match = /^(\d+)\/(\d+)$/.exec(process.env.YC_CHECK_SHARD || "");
  if (!match) return null;
  const [index, count] = [Number(match[1]), Number(match[2])];
  return index >= 1 && index <= count && count > 1 ? { index, count } : null;
}

/**
 * Runs the section files of `dir` in name order, each `async (t) => {}`
 * with the shared context `t` (a section may add to it, like the page).
 * The sections share the page, so they always run in order, from the
 * first; `stopAfter` (a file name without .cjs) ends the run after it.
 * With a shard (checkShard), only its files: `t.shard` says which; a file
 * left to another shard still applies its exported `fixtures(t)` (the state
 * later sections rely on), in its place.
 */
async function runChecks(dir, t, { stopAfter } = {}) {
  const files = fs.readdirSync(dir).filter((file) => file.endsWith(".cjs")).sort();
  const shard = checkShard();
  const inShard = (i) =>
    !shard || i === 0 || i === files.length - 1 || (i - 1) % shard.count === shard.index - 1;
  if (shard) t.shard = { ...shard, files: files.filter((_, i) => inShard(i)).length - 2 };
  for (const [i, file] of files.entries()) {
    const check = require(path.join(dir, file));
    // A section another shard runs: only the state it leaves for the later
    // ones (its `fixtures`, when it has some).
    if (!inShard(i)) await check.fixtures?.(t);
    else await check(t);
    if (file === `${stopAfter}.cjs`) return;
  }
}

/** Runs `run({ browser, server })`, then closes both (also on a failure). */
async function withBrowser(run) {
  const server = await serveRepository();
  let browser;
  try {
    browser = await launchBrowser();
    await run({ browser, server });
  } finally {
    await browser?.close();
    server.close();
  }
}

module.exports = { runChecks, withBrowser };
