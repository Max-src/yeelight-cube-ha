// The real card modules in the Node tests, without a browser: import this
// first, then `await cardModule("wheel-picker")` or `await cardClass("clock-card")`.
//
// Lit and the cards only need a few browser objects to load; nothing is
// rendered here (tests/card-events-browser.cjs runs the cards in a browser).
// What the tests check are the cards' own methods, on a card built with
// `cardOn(Class, fields)`: the real class, its state and what surrounds it
// (hass, requestUpdate...) given by the test.
const WWW = "../custom_components/yeelight_cube/www";

const element = () => ({
  append() {},
  appendChild() {},
  remove() {},
  setAttribute() {},
  addEventListener() {},
  removeEventListener() {},
  style: {},
  content: {},
});
const listeners = { addEventListener() {}, removeEventListener() {} };
const defined = new Map();

globalThis.HTMLElement ??= class HTMLElement {};
globalThis.customElements ??= {
  define: (tag, elementClass) => void defined.set(tag, elementClass),
  get: (tag) => defined.get(tag),
};
globalThis.document ??= {
  ...listeners,
  createTreeWalker: () => ({}),
  createElement: element,
  createComment: element,
  head: element(),
  body: element(),
  querySelector: () => null,
};
globalThis.addEventListener ??= listeners.addEventListener;
globalThis.removeEventListener ??= listeners.removeEventListener;
globalThis.window ??= globalThis;

/** A module of the cards (its file name without .js). */
export const cardModule = (name) => import(`${WWW}/${name}.js`);

/** The class of a card or editor ("clock-card", "clock-card-editor") or of
 * another element (its file and tag: "wheel-picker", "yc-wheel"). */
export async function cardClass(name, tag = `yeelight-cube-${name}`) {
  await cardModule(tag.startsWith("yeelight-cube-") ? tag : name);
  const found = globalThis.customElements.get(tag);
  if (!found) throw new Error(`${tag} is not defined`);
  return found;
}

/** `fields` (an object literal, its getters kept) as a card of `Class`: the
 * class's methods, the fields over them. Its constructor is not run. */
export const cardOn = (Class, fields) => Object.setPrototypeOf(fields, Class.prototype);

/** Browser functions given by a test (`fakes`, by name), put back after it. */
export function stubGlobals(context, fakes) {
  const saved = Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  context.after(() => {
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
  });
}

/** A Lit template as text, its nested templates and lists included: what a
 * test looks for in it. Functions and other objects are left out. */
export function markup(value) {
  if (value == null || typeof value === "symbol" || typeof value === "function") return "";
  if (Array.isArray(value)) return value.map(markup).join("");
  if (typeof value !== "object") return String(value);
  if (value.strings) return value.strings.map((part, index) => part + markup(value.values[index])).join("");
  return Array.isArray(value.values) ? value.values.map(markup).join("") : ""; // a directive (repeat, unsafeHTML)
}
