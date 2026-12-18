import assert from "node:assert/strict";
import test from "node:test";

// The page the diagnostics run in: listeners, sessionStorage writes and the
// timers, which the tests drive.
function page() {
  const listeners = { window: new Map(), document: new Map() };
  const target = (name) => ({
    addEventListener: (type, fn) => listeners[name].set(type, fn),
    removeEventListener: (type, fn) => {
      if (listeners[name].get(type) === fn) listeners[name].delete(type);
    },
  });
  const writes = [];
  const storage = new Map();
  Object.assign(globalThis, {
    window: target("window"),
    document: {
      ...target("document"),
      visibilityState: "visible",
      // No error cards on this page.
      createTreeWalker: () => ({ nextNode: () => null }),
    },
    NodeFilter: { SHOW_ELEMENT: 1 },
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        writes.push(JSON.parse(value));
        storage.set(key, value);
      },
      removeItem: (key) => storage.delete(key),
    },
    location: { href: "http://ha.local/lovelace/0" },
    customElements: { get: () => undefined, whenDefined: () => new Promise(() => {}) },
  });
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
  Object.defineProperty(globalThis, "performance", {
    value: { getEntriesByType: () => [] },
    configurable: true,
  });
  const fire = (where, type, event = {}) => listeners[where].get(type)?.(event);
  return { listeners, writes, fire };
}

let loads = 0;
async function install() {
  delete globalThis.window?.yeelightCubeDiagnostics;
  await import(`../custom_components/yeelight_cube/www/frontend-diagnostics.js?${loads++}`);
  return globalThis.window.yeelightCubeDiagnostics;
}

test("diagnostics write their report at most once a second, at once when the page goes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const { writes, fire, listeners } = page();
  const diagnostics = await install();
  // Started: one write, a tick later.
  assert.equal(writes.length, 0);
  t.mock.timers.tick(0);
  assert.equal(writes.length, 1);
  // A burst of events: one more write, a second after the last one.
  for (let index = 0; index < 20; index++)
    fire("window", "error", { message: `Error ${index}`, lineno: index });
  t.mock.timers.tick(500);
  assert.equal(writes.length, 1);
  t.mock.timers.tick(500);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].events.length, 21);
  // Hidden or left: written at once, with the event.
  fire("window", "offline");
  globalThis.document.visibilityState = "hidden";
  fire("document", "visibilitychange");
  assert.equal(writes.length, 3);
  assert.equal(writes[2].events.at(-1).kind, "offline");
  fire("window", "pagehide");
  assert.equal(writes.length, 4);
  assert.equal(writes[3].events.at(-1).kind, "pagehide");
  // Stopped: no listener, no timer left.
  fire("window", "online");
  diagnostics.stop();
  t.mock.timers.tick(5000);
  assert.equal(writes.length, 4);
  assert.equal(listeners.window.size, 0);
  assert.equal(listeners.document.size, 0);
});

test("an event repeating in a loop is counted, not pushed again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 2_000_000 });
  const { fire } = page();
  const diagnostics = await install();
  const error = { message: "Boom", lineno: 3 };
  for (let index = 0; index < 50; index++) fire("window", "error", error);
  fire("window", "error", { message: "Other", lineno: 4 });
  let events = diagnostics.report().current.events;
  const booms = events.filter((event) => event.message === "Boom");
  assert.equal(booms.length, 1);
  assert.equal(booms[0].repeats, 49);
  assert.ok(events.some((event) => event.message === "Other"));
  // Long after, the same error is a new event.
  t.mock.timers.tick(6000);
  fire("window", "error", error);
  events = diagnostics.report().current.events;
  assert.equal(events.filter((event) => event.message === "Boom").length, 2);
  diagnostics.stop();
});
