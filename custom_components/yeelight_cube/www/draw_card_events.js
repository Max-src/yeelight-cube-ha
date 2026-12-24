// Event handler functions for Yeelight Cube Draw Card
// Each function should be exported and receive the card instance as first argument if needed
import { cellLabel, handleGridKey } from "./keyboard-access.js";
import { closestColorName } from "./swatch-utils.js";

// A stroke (pencil or eraser) saves one Undo step when it starts, wherever
// the press lands (a pixel, then the grid it bubbles to), and ends when the
// press is released anywhere: outside the grid too, so moving back over it
// with no button held paints nothing.
const STROKE_ENDS = ["mouseup", "touchend", "touchcancel", "pointercancel"];

function beginStroke(card, e) {
  // A right press is the eraser's context menu (erasePixel), not a stroke.
  if (e && typeof e.button === "number" && e.button !== 0) return false;
  if (!card.pencilMode && !card.eraserMode) return false;
  if (card._drawingActive) return true;
  card._pushMatrixHistory();
  card._drawingActive = true;
  card.isDrawing = true;
  const end = () => endDraw(card);
  card._strokeEnd = end;
  for (const type of STROKE_ENDS) window.addEventListener(type, end);
  return true;
}

export function drawPixel(card, e, idx) {
  e.preventDefault();
  if (!beginStroke(card, e)) return;
  if (card.pencilMode) {
    card._setPixel(idx);
  } else {
    card.matrixOperations.erasePixel(null, idx);
  }
}

export function startDraw(card, e) {
  beginStroke(card, e);
}

export function endDraw(card, e) {
  card.isDrawing = false;
  card._drawingActive = false;
  const end = card._strokeEnd;
  card._strokeEnd = null;
  if (end) for (const type of STROKE_ENDS) window.removeEventListener(type, end);
}

export function drawMove(card, e) {
  if (!card._drawingActive) return;
  // Released where no mouseup reached the page (another window).
  if (!e.touches && e.buttons === 0) {
    endDraw(card);
    return;
  }
  let clientX, clientY;
  if (e.touches && e.touches.length) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  } else {
    clientX = e.clientX;
    clientY = e.clientY;
  }
  const container = card.shadowRoot.querySelector(".matrix");
  if (!container) return;
  const rect = container.getBoundingClientRect();
  // The cell under the pointer in the area's view, and the pixel it shows.
  const view = card._drawingView();
  const x = Math.floor((clientX - rect.left) / (rect.width / view.cols));
  const y = Math.floor((clientY - rect.top) / (rect.height / view.rows));
  if (x >= 0 && x < view.cols && y >= 0 && y < view.rows) {
    const idx = view.source[y * view.cols + x];
    if (card.pencilMode) {
      card._setPixel(idx);
    } else if (card.eraserMode) {
      card.matrixOperations.erasePixel(null, idx);
    }
  }
}

export function erasePixel(card, e, idx) {
  e.preventDefault();
  // For single pixel erase (not drag), push history here
  if (!card._drawingActive) card._pushMatrixHistory();
  card.matrixOperations.erasePixel(null, idx);
}

// ---------------------------------------------------------------------------
// The keyboard on the drawing (keyboard-access.js): the grid takes the
// focus, the arrow keys (Home / End) move a cursor cell, Enter / Space use the
// current tool there, as a click would. The cursor is a cell of the area's
// view (from its top-left), kept on the grid when the view turns.
// ---------------------------------------------------------------------------

/** The keyboard cursor's cell `{ x, y }` in the drawing area's view. */
export function matrixCursor(card, view = card._drawingView()) {
  const cursor = card._matrixCursor || { x: 0, y: 0 };
  return {
    x: Math.max(0, Math.min(view.cols - 1, cursor.x)),
    y: Math.max(0, Math.min(view.rows - 1, cursor.y)),
  };
}

// The drawing's pixel a cell of the view shows.
const pixelAt = (view, { x, y }) => view.source[y * view.cols + x];

/** The cursor's cell read out: "Column 3, row 2, red". */
export function matrixCursorLabel(card, view = card._drawingView(), absent = null) {
  const cursor = matrixCursor(card, view);
  const idx = pixelAt(view, cursor);
  const color = card.matrix?.[idx];
  const name = !color || color.toLowerCase() === "#000000" ? "off" : closestColorName(color);
  return cellLabel(cursor.x, cursor.y, absent?.[idx] ? `${name}, not shown on the lamp` : name);
}

/** The current tool on pixel `idx`, as a click there (one Undo step for a
 * pencil or eraser cell that changes). */
export function paintAt(card, idx) {
  if (idx == null) return;
  if (card.pencilMode || card.eraserMode) {
    const color = card.pencilMode ? card.selectedColor : "#000000";
    if (card.matrix && card.matrix[idx] === color) return;
    card._pushMatrixHistory();
    if (card.pencilMode) card._setPixel(idx);
    else card.matrixOperations.erasePixel(null, idx);
    return;
  }
  // The area a fill takes from there (as the mouse over it shows), then the
  // tool (fill, fill all, eyedropper).
  card._onMatrixMouseOver(idx);
  card._onMatrixClick(idx);
}

export function onMatrixKeyDown(card, e) {
  const view = card._drawingView();
  handleGridKey(e, {
    cols: view.cols,
    rows: view.rows,
    position: matrixCursor(card, view),
    move: (next) => {
      card._matrixCursor = next;
      card._keyboardCursor = true;
      // The fill's area follows the cursor (and the card shows it).
      card._onMatrixMouseOver(pixelAt(view, next));
    },
    activate: (position) => {
      card._keyboardCursor = true;
      paintAt(card, pixelAt(view, position));
      card.requestUpdate?.();
    },
  });
}

/** The grid focused from the keyboard (not a click): the cursor shows. */
export function onMatrixFocus(card, e) {
  if (e.target !== e.currentTarget || !e.target.matches?.(":focus-visible")) return;
  card._keyboardCursor = true;
  card._onMatrixMouseOver(pixelAt(card._drawingView(), matrixCursor(card)));
}

export function onMatrixBlur(card) {
  if (!card._keyboardCursor) return;
  card._keyboardCursor = false;
  card._onMatrixMouseLeave();
}
