import assert from "node:assert/strict";
import test from "node:test";

// Minimal DOM stand-ins: the dispatcher only needs Element, attributes,
// getRootNode() and event.composedPath().
class FakeElement {
  constructor(attrs = {}, root = null, children = []) {
    this.attrs = attrs;
    this.root = root;
    this.children = children;
    this.listeners = [];
  }
  getAttribute(name) {
    return this.attrs[name] ?? null;
  }
  hasAttribute(name) {
    return name in this.attrs;
  }
  getRootNode() {
    return this.root;
  }
  // Only the selectors bindHostEvents asks: [name],[name].
  matches(selector) {
    return selector
      .split(",")
      .some((part) => this.hasAttribute(part.slice(1, -1)));
  }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  addEventListener(type, fn, options) {
    this.listeners.push([type, options]);
  }
}
globalThis.Element = FakeElement;
// The card's renders, as bindHostEvents's MutationObserver sees them.
const observers = [];
globalThis.MutationObserver = class {
  constructor(callback) {
    this.callback = callback;
    observers.push(this);
  }
  observe(root, options) {
    this.root = root;
    this.options = options;
  }
};
const { bindHostEvents, hostEventAttrs } = await import(
  "../custom_components/yeelight_cube/www/host-events.js"
);

function setup(allowed = () => true) {
  const listeners = {};
  const hostListeners = [];
  const root = {
    children: [],
    addEventListener(type, fn, options) {
      assert.equal(options.capture, true, type);
      listeners[type] = fn;
    },
  };
  const calls = [];
  const host = {
    renderRoot: root,
    _slChange: (...args) => calls.push(["_slChange", ...args]),
    _slWheel: (...args) => calls.push(["_slWheel", ...args]),
    handleGridDelete: (...args) => calls.push(["handleGridDelete", ...args]),
    secret: () => calls.push(["secret"]),
    addEventListener: (type, fn, options) => hostListeners.push([type, options]),
  };
  bindHostEvents(host, allowed);
  const fire = (type, path) => {
    const event = {
      type,
      stopped: false,
      composedPath: () => [...path, root],
      stopPropagation() {
        this.stopped = true;
      },
    };
    listeners[type](event);
    return event;
  };
  return { root, host, calls, fire, listeners, hostListeners };
}

test("attributes name handlers and arguments without any script", () => {
  assert.equal(
    hostEventAttrs({ click: "handleGridDelete", input: null }, ["$event", 3]),
    `data-on-click="handleGridDelete" data-args="[&quot;$event&quot;,3]"`,
  );
});

test("data-args cannot leave their attribute and read back as the same JSON", () => {
  const args = ["it's", '"quoted"', "<b>&amp;</b>", 1];
  const attrs = hostEventAttrs({ click: "handleGridDelete" }, args);
  const value = attrs.match(/data-args="([^"]*)"/)[1];
  assert.doesNotMatch(value, /['<>]/);
  // What the browser's attribute parsing gives back (getAttribute).
  const read = value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  assert.deepEqual(JSON.parse(read), args);
});

test("the innermost handler runs once, with the event and its element", () => {
  const { root, calls, fire } = setup();
  const container = new FakeElement({ "data-on-wheel": "_slWheel" }, root);
  const wrapper = new FakeElement({ "data-on-wheel": "_slWheel" }, root);
  const svg = new FakeElement({}, root);
  fire("wheel", [svg, wrapper, container]);
  assert.equal(calls.length, 1); // inline handlers fired twice here
  assert.equal(calls[0][2], wrapper);
});

test("data-args pass values, $event and $element", () => {
  const { root, calls, fire } = setup();
  const button = new FakeElement(
    { "data-on-click": "handleGridDelete", "data-args": '["$event",2,"$element"]' },
    root,
  );
  fire("click", [button]);
  assert.equal(calls[0][1].type, "click");
  assert.deepEqual(calls[0].slice(2), [2, button]);
});

test("data-stop ends the search and stops the event, like stopPropagation", () => {
  const { root, calls, fire } = setup();
  const item = new FakeElement({ "data-on-click": "handleGridDelete" }, root);
  const del = new FakeElement(
    { "data-on-click": "handleGridDelete", "data-args": "[5]", "data-stop": "click" },
    root,
  );
  const event = fire("click", [del, item]);
  assert.deepEqual(calls, [["handleGridDelete", 5]]);
  assert.equal(event.stopped, true);
  // Without data-stop the event goes on to the card's own listeners.
  assert.equal(fire("click", [item]).stopped, false);
});

test("foreign and unlisted methods never run", () => {
  const { root, calls, fire } = setup((name) => name.startsWith("_sl"));
  const track = new FakeElement({ "data-on-mousedown": "_slChange" }, root);
  const input = new FakeElement({ "data-stop": "mousedown touchstart" }, root);
  assert.equal(fire("mousedown", [input, track]).stopped, true);
  assert.equal(calls.length, 0);
  // Not allowed by this host.
  fire("click", [new FakeElement({ "data-on-click": "secret" }, root)]);
  assert.equal(calls.length, 0);
  // Markup of a nested component (another shadow root) is left alone.
  const nested = new FakeElement({ "data-on-input": "_slChange" }, {});
  fire("input", [nested, track]);
  assert.equal(calls.length, 0);
});

test("real wheel and touch input is routed to the card, only where it is handled", () => {
  // Chromium needs element listeners to deliver wheel/touch input at all;
  // on the whole card they would make every scroll over it wait.
  const { root, hostListeners } = setup();
  assert.deepEqual(hostListeners, []);
  const observer = observers.at(-1);
  assert.equal(observer.root, root);
  assert.equal(observer.options.subtree, true);
  const kinds = (element) =>
    element.listeners.map(([type, options]) => `${type}:${options.passive}`).sort();
  // A render adds a slider: its wheel area and its drag handle.
  const handle = new FakeElement({ "data-on-touchstart": "_slStartDrag" }, root);
  const plain = new FakeElement({ "data-on-click": "_slChange" }, root);
  const slider = new FakeElement({ "data-on-wheel": "_slWheel" }, root, [handle, plain]);
  observer.callback([{ type: "childList", addedNodes: [slider] }]);
  assert.deepEqual(kinds(slider), ["wheel:false"]);
  assert.deepEqual(kinds(handle), ["touchmove:false", "touchstart:false"]);
  assert.deepEqual(kinds(plain), []);
  // Seen again (re-added, or an attribute set): never listened to twice;
  // a handler named later gets its listener.
  handle.attrs["data-on-wheel"] = "_slWheel";
  observer.callback([
    { type: "childList", addedNodes: [slider] },
    { type: "attributes", target: handle },
  ]);
  assert.deepEqual(kinds(slider), ["wheel:false"]);
  assert.deepEqual(kinds(handle), ["touchmove:false", "touchstart:false", "wheel:false"]);
});

test("a root is bound once, however often the card reconnects", () => {
  const { host, listeners } = setup();
  const first = listeners.click;
  bindHostEvents(host, () => true);
  assert.equal(listeners.click, first);
});
