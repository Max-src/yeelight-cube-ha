// Keyboard and screen reader use of the cards' controls, in one place: the
// keys that activate a control (Enter / Space), the arrow keys of a list
// (a gallery wheel, the Colors card) or a grid (the Draw card's drawing),
// Alt + arrows to move an item in a list, the labels read out and the focus
// outline (keyboard only: :focus-visible, so a mouse or a finger sees no
// change). The cards only say what a key does; how keys are read is here.
//
// No Lit here: the Node tests import it (tests/keyboard-access.test.mjs).

/** Enter / Space: the keys that activate an element exposed as a button. */
export const isActivationKey = (event) =>
  event.key === "Enter" || event.key === " " || event.key === "Spacebar";

/**
 * A keydown listener that runs `handler(event)` on Enter / Space, the key's
 * own effect (a page scroll, a form submit) prevented. `stopOthers`: the
 * other keys stop there too (a control inside an item that has keys of its
 * own).
 */
export function activateOnKey(handler, { stopOthers = false } = {}) {
  return (event) => {
    if (isActivationKey(event)) {
      event.preventDefault();
      handler(event);
    } else if (stopOthers) event.stopPropagation();
  };
}

// A modifier other than Shift: the key belongs to the browser or the system
// (Alt + arrows: moving an item, handled apart).
const modified = (event) => !!(event.altKey || event.ctrlKey || event.metaKey);

const ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

// The arrows a list's orientation listens to, as -1 / +1.
const LIST_ARROWS = {
  vertical: { ArrowUp: -1, ArrowDown: 1 },
  horizontal: { ArrowLeft: -1, ArrowRight: 1 },
  both: { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 },
};

const clamp = (value, max) => Math.max(0, Math.min(max, value));

/**
 * The cell a key moves to in a grid of `cols` x `rows` from `{ x, y }`:
 * arrows one cell (stopping at the edges), Home / End the row's first and
 * last, Ctrl + Home / End the first and last cell. null: not a move key.
 */
export function gridStep(position, event, cols, rows) {
  const x = clamp(position?.x ?? 0, cols - 1);
  const y = clamp(position?.y ?? 0, rows - 1);
  if (event.key === "Home") return event.ctrlKey ? { x: 0, y: 0 } : { x: 0, y };
  if (event.key === "End")
    return event.ctrlKey ? { x: cols - 1, y: rows - 1 } : { x: cols - 1, y };
  const step = ARROWS[event.key];
  if (!step || modified(event)) return null;
  return { x: clamp(x + step[0], cols - 1), y: clamp(y + step[1], rows - 1) };
}

/**
 * The index a key moves to in a list of `count` items from `index`: the
 * arrows of its orientation ("vertical", "horizontal" or "both") one item,
 * Home / End the first and last. Past the ends only with `wrap`. null: not a
 * move key (or a modifier is held).
 */
export function listStep(index, count, event, { orientation = "both", wrap = false } = {}) {
  if (count < 1 || modified(event)) return null;
  if (event.key === "Home") return 0;
  if (event.key === "End") return count - 1;
  const step = LIST_ARROWS[orientation]?.[event.key];
  if (!step) return null;
  const next = index + step;
  if (wrap && count > 1) return (next + count) % count;
  return clamp(next, count - 1);
}

/**
 * The item above (`step` -1) or below (+1) item `index`, from where the items
 * are on the page (`boxes`: their bounding boxes, tiles of any height): the
 * nearest row, and in it the nearest item, one over or under it first.
 * `index` itself at the first or last row; null when all are in one row.
 */
export function rowStep(boxes, index, step) {
  const from = boxes[index];
  const middle = (box) => (box.left + box.right) / 2;
  // A little overlap is still another row (a tile grown under the pointer).
  const beyond = (box, way) => {
    const slack = Math.min(box.bottom - box.top, from.bottom - from.top) / 4;
    return way > 0 ? box.top >= from.bottom - slack : box.bottom <= from.top + slack;
  };
  const inRow = (way) => boxes.map((_, at) => at).filter((at) => at !== index && beyond(boxes[at], way));
  const candidates = inRow(step);
  if (!candidates.length) return inRow(-step).length ? index : null;
  const rank = (at) => {
    const box = boxes[at];
    return [
      box.left < from.right && box.right > from.left ? 0 : 1,
      step > 0 ? box.top : -box.bottom,
      Math.abs(middle(box) - middle(from)),
    ];
  };
  return candidates
    .map((at) => [at, rank(at)])
    .sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])[0][0];
}

/** Alt + an arrow of the list's orientation: -1 (earlier) or +1 (later),
 * else null. Moves an item in an ordered list. */
export function reorderStep(event, orientation = "both") {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  return LIST_ARROWS[orientation]?.[event.key] ?? null;
}

/** A copy of `list` with the item at `from` moved to `to` (clamped). */
export function moveItem(list, from, to) {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(clamp(to, next.length), 0, item);
  return next;
}

/**
 * A grid's keydown: arrows (Home / End) move its cursor (`move(position)`),
 * Enter / Space `activate(position)`. Returns whether the key was used.
 */
export function handleGridKey(event, { cols, rows, position, move, activate }) {
  if (isActivationKey(event) && !modified(event)) {
    event.preventDefault();
    activate?.(position);
    return true;
  }
  const next = gridStep(position, event, cols, rows);
  if (!next) return false;
  event.preventDefault();
  if (next.x !== position?.x || next.y !== position?.y) move(next);
  return true;
}

/**
 * A list's keydown, on its item `index` of `count`: arrows (Home / End)
 * `move(next)`, Enter / Space `activate(index)` when given, Alt + arrows
 * `reorder(step)` when given. `boxes()`: the items' bounding boxes, for items
 * in rows: up / down go to the row above / below (rowStep). Returns whether
 * the key was used.
 */
export function handleListKey(
  event,
  { index, count, orientation = "both", wrap = false, move, activate, reorder, boxes },
) {
  if (reorder) {
    const step = reorderStep(event, orientation);
    if (step !== null) {
      event.preventDefault();
      reorder(step);
      return true;
    }
  }
  if (activate && isActivationKey(event) && !modified(event)) {
    event.preventDefault();
    activate(index);
    return true;
  }
  const rows = boxes && !modified(event) ? ARROWS[event.key]?.[1] : 0;
  const next =
    (rows ? rowStep(boxes(), index, rows) : null) ??
    listStep(index, count, event, { orientation, wrap });
  if (next === null) return false;
  event.preventDefault();
  if (next !== index) move?.(next);
  return true;
}

/** A grid cell read out: "Column 3, row 2, red" (`x`, `y` from 0). */
export function cellLabel(x, y, description) {
  return `Column ${x + 1}, row ${y + 1}${description ? `, ${description}` : ""}`;
}

/** An item of a list read out: "Color 2 of 5, #ff0000" (`index` from 0). */
export function itemLabel(noun, index, count, description) {
  return `${noun} ${index + 1} of ${count}${description ? `, ${description}` : ""}`;
}

/** Once `host` (a Lit element) has rendered, focus what `find()` returns:
 * the item a key moved to, re-rendered in its new place. */
export function focusAfterUpdate(host, find) {
  return Promise.resolve(host.updateComplete).then(() => find()?.focus?.());
}

/** The focus outline of `selector` for the keyboard (never for a mouse or a
 * finger: :focus-visible). */
export const focusRing = (selector, offset = 2) => `
  ${selector}:focus { outline: none; }
  ${selector}:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: ${offset}px;
  }
`;

/** Text for screen readers only (a live label), taking no room. */
export const SR_ONLY_STYLES = `
  .yc-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;
