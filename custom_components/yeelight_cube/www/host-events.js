/**
 * Delegated events for markup that shared renderers build as HTML strings.
 *
 * Inline handlers (onclick="this.getRootNode().host.x(event)") are script in
 * attributes: a strict Content Security Policy blocks them, and the markup can
 * name any method of the card. Instead an element names its handlers in data
 * attributes and one listener per event type, on the card's shadow root (so
 * event.target stays the real element), calls them:
 *
 *   <button data-on-click="handleGridDelete"
 *           data-args="[&quot;$event&quot;,3]" data-stop="click">
 *
 * - The handler is looked up on the element's own shadow-root host (what
 *   `this.getRootNode().host` meant), and only if the host allows it.
 * - Without data-args the handler gets (event, element): `element` is the one
 *   carrying the attribute (inline handlers had it as event.currentTarget).
 *   In data-args (JSON, HTML-escaped: the attribute reads back the same
 *   JSON), "$event" and "$element" stand for those two.
 * - Only the innermost element handling an event type runs, so nested
 *   controls never fire twice.
 * - The listeners run in the capture phase, so a handler runs before the
 *   card's own listeners on elements around it, as an inline handler on the
 *   element did. data-stop="click" then stops the event there (the inline
 *   `event.stopPropagation()`); on an element without a handler it only stops.
 */
import { escapeHtml } from "./html-escape-utils.js";

const EVENTS = [
  ["click"],
  ["input"],
  ["change"],
  ["keydown"],
  ["focusin"],
  ["focusout"],
  ["mousedown"],
  ["mouseup"],
  // Handlers call preventDefault (drags, wheel steps): not passive.
  ["touchstart", { passive: false }],
  ["touchend"],
  ["wheel", { passive: false }],
];

/**
 * data-* attributes for `handlers` ({ click: "method" }), optional args and
 * the event types to stop after the handler ran (`stop`: "click", ...).
 */
export function hostEventAttrs(handlers, args, stop) {
  const attrs = Object.entries(handlers)
    .filter(([, method]) => method)
    .map(([type, method]) => `data-on-${type}="${method}"`);
  if (args) attrs.push(`data-args="${escapeHtml(JSON.stringify(args))}"`);
  if (stop) attrs.push(`data-stop="${stop}"`);
  return attrs.join(" ");
}

const BOUND = new WeakSet();

/**
 * Listen on the host's shadow root for its delegated events. Call it from
 * connectedCallback (after super.connectedCallback(), which creates the root);
 * it binds once per root.
 * @param {HTMLElement} host
 * @param {(name: string) => boolean} allowed - which methods markup may call
 */
export function bindHostEvents(host, allowed) {
  const root = host.renderRoot || host.shadowRoot;
  if (!root || BOUND.has(root)) return;
  BOUND.add(root);
  for (const [type, options] of EVENTS)
    root.addEventListener(
      type,
      (event) => dispatch(host, root, allowed, event),
      { ...options, capture: true },
    );
  // Chromium only sends wheel and touch input to the page over areas with an
  // element listener for it (a shadow-root listener does not count), so a
  // real mouse wheel or finger reaches the listeners above only through
  // element listeners: no-op ones, not passive (the handlers may call
  // preventDefault: wheel steps, drags, and a drag's touchmoves, which the
  // browser lets cancel when its touchstart met such a listener). Only on
  // the elements naming a wheel or touchstart handler, found as the card
  // renders: on the whole card they made every scroll over it wait for the
  // page's script.
  watchInputAreas(root);
}

// The handler attributes that need element listeners, and the listeners
// they get: a drag starting on a touchstart handler's element follows the
// finger with touchmove (on the document), cancelable like the touchstart.
const INPUT_AREAS = {
  "data-on-wheel": ["wheel"],
  "data-on-touchstart": ["touchstart", "touchmove"],
};
const INPUT_SELECTOR = Object.keys(INPUT_AREAS)
  .map((name) => `[${name}]`)
  .join(",");
const noop = () => {};

// Give `node` and its descendants naming a wheel or touchstart handler their
// no-op listeners, once each.
function markInputAreas(node, marked) {
  if (!(node instanceof Element)) return;
  const found = node.matches(INPUT_SELECTOR) ? [node] : [];
  found.push(...node.querySelectorAll(INPUT_SELECTOR));
  for (const element of found) {
    let done = marked.get(element);
    if (!done) marked.set(element, (done = new Set()));
    for (const [name, types] of Object.entries(INPUT_AREAS)) {
      if (!element.hasAttribute(name)) continue;
      for (const type of types) {
        if (done.has(type)) continue;
        done.add(type);
        element.addEventListener(type, noop, { passive: false });
      }
    }
  }
}

function watchInputAreas(root) {
  const marked = new WeakMap();
  for (const child of root.children || []) markInputAreas(child, marked);
  if (typeof MutationObserver !== "function") return;
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes") markInputAreas(record.target, marked);
      else for (const node of record.addedNodes) markInputAreas(node, marked);
    }
  }).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: Object.keys(INPUT_AREAS),
  });
}

function dispatch(host, root, allowed, event) {
  const type = event.type;
  for (const node of event.composedPath()) {
    if (node === root) return;
    if (!(node instanceof Element)) continue;
    const method = node.getAttribute(`data-on-${type}`);
    const stops = node.getAttribute("data-stop")?.split(/\s+/).includes(type);
    if (!method && !stops) continue;
    // Markup of a nested component is that component's business.
    if (node.getRootNode() !== root) return;
    if (method && allowed(method) && typeof host[method] === "function") {
      const raw = node.getAttribute("data-args");
      const args = raw
        ? JSON.parse(raw).map((arg) =>
            arg === "$event" ? event : arg === "$element" ? node : arg,
          )
        : [event, node];
      host[method](...args);
    }
    if (stops) event.stopPropagation();
    return;
  }
}
