// Storage utilities for Yeelight Cube Draw Card
// Centralized storage management with consistent error handling

import {
  GRID_COLS,
  GRID_MAX_COLS,
  GRID_ROWS,
  OFF_COLOR,
  LS_TOOL_VISIBILITY,
  LS_ACTION_VISIBILITY,
} from "./draw_card_const.js";
import { normalizeRecentColors } from "./draw_card_state.js";

const STORAGE_KEYS = {
  // The drawing: one per lamp ("yeelight_cube_matrix:<entity id>"); this
  // key alone is the one all cards shared before.
  MATRIX: "yeelight_cube_matrix",
  MATRIX_VIEW: "yeelight_cube_matrix_view",
  ART_ORIENTATION: "yeelight_cube_pixel_art_orientation",
  RECENT_COLORS: "yeelight_cube_recent_colors",
  IMAGE_PALETTE: "yeelight_cube_image_palette",
  TOOL_VISIBILITY: LS_TOOL_VISIBILITY,
  ACTION_VISIBILITY: LS_ACTION_VISIBILITY,
};

/**
 * Generic storage utility with automatic JSON handling and error recovery
 */
class StorageManager {
  static load(key, defaultValue, validator = null) {
    try {
      const stored = localStorage.getItem(key);
      if (!stored) return defaultValue;

      const parsed = JSON.parse(stored);

      // Optional validation
      if (validator && !validator(parsed)) {
        console.warn(`[Storage] Invalid data for key ${key}, using default`);
        return defaultValue;
      }

      return parsed;
    } catch (e) {
      console.warn(`[Storage] Failed to load ${key}:`, e);
      return defaultValue;
    }
  }

  static remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn(`[Storage] Failed to remove ${key}:`, e);
    }
  }

  static save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn(`[Storage] Failed to save ${key}:`, e);
      return false;
    }
  }
}

/** Whether stored data is a drawing: GRID_ROWS rows of 20 to 40 colors. */
export function isDrawing(data) {
  if (!Array.isArray(data) || data.length % GRID_ROWS) return false;
  const width = data.length / GRID_ROWS;
  return (
    width >= GRID_COLS &&
    width <= GRID_MAX_COLS &&
    data.every((color) => typeof color === "string")
  );
}

// One drawing per lamp (the card's first entity): a Cube Lite's and a Cube
// Matrix's cards in one browser each keep their own.
const matrixKey = (entity) => `${STORAGE_KEYS.MATRIX}:${entity || ""}`;

const isBlank = (matrix) =>
  matrix.every((color) => color.toLowerCase() === OFF_COLOR.toLowerCase());

const MATRIX_SAVE_DELAY_MS = 300;
// The drawings still to write, by storage key.
const pendingMatrices = new Map();
let matrixSaveTimer = null;

function flushMatrix() {
  clearTimeout(matrixSaveTimer);
  matrixSaveTimer = null;
  let saved = true;
  for (const [key, matrix] of pendingMatrices)
    saved = StorageManager.save(key, matrix) && saved;
  pendingMatrices.clear();
  return saved;
}

// Write a pending drawing before the page goes away (tab hidden, closed or
// reloaded): browsers may not run the timer then.
globalThis.addEventListener?.("pagehide", flushMatrix);
globalThis.document?.addEventListener?.("visibilitychange", () => {
  if (globalThis.document.visibilityState === "hidden") flushMatrix();
});

/**
 * Specific storage functions for different data types
 */
export const StorageUtils = {
  // Matrix storage (the drawing's colors: 20 x 5, or width x 5 for a Cube
  // Matrix of 5 modules or more, up to 40 columns), one per lamp. null when
  // there is none (anything else than a drawing is dropped).
  loadMatrix(entity) {
    const key = matrixKey(entity);
    // A drawing still waiting to be written is the latest one.
    const pending = pendingMatrices.get(key);
    if (pending) return [...pending];
    return StorageManager.load(key, null, isDrawing);
  },

  // Batched: a drag paints many cells in a row, and each synchronous
  // localStorage write (JSON of the whole grid) costs a frame. The latest
  // grid is written once the drawing pauses, and at once when the page is
  // hidden or closed, so nothing is lost.
  saveMatrix(matrix, entity) {
    pendingMatrices.set(matrixKey(entity), matrix);
    clearTimeout(matrixSaveTimer);
    matrixSaveTimer = setTimeout(flushMatrix, MATRIX_SAVE_DELAY_MS);
    return true;
  },

  flushMatrix() {
    return flushMatrix();
  },

  // The drawing every card shared before (one key for the browser), if one
  // is left to hand over. An empty or unreadable one is removed.
  sharedMatrix() {
    const shared = StorageManager.load(STORAGE_KEYS.MATRIX, null, isDrawing);
    if (shared && !isBlank(shared)) return shared;
    StorageManager.remove(STORAGE_KEYS.MATRIX);
    return null;
  },

  // Hand that drawing over to `entity`'s card when it is `width` wide (or
  // any width with `anyWidth`) and the lamp has none of its own yet: kept
  // as that lamp's drawing, and the shared one removed. Returns it, or null.
  claimSharedMatrix(entity, width, { anyWidth = false } = {}) {
    const shared = this.sharedMatrix();
    if (!shared || this.loadMatrix(entity)) return null;
    if (!anyWidth && shared.length / GRID_ROWS !== width) return null;
    if (!StorageManager.save(matrixKey(entity), shared)) return null;
    StorageManager.remove(STORAGE_KEYS.MATRIX);
    return shared;
  },

  // The drawing area's view: true vertical, false landscape, null never
  // chosen (it then follows the lamp's orientation).
  loadDrawingView() {
    return StorageManager.load(STORAGE_KEYS.MATRIX_VIEW, null, (data) =>
      typeof data === "boolean",
    );
  },

  saveDrawingView(vertical) {
    return StorageManager.save(STORAGE_KEYS.MATRIX_VIEW, !!vertical);
  },

  // The orientation picked in the pixel-art gallery's filter, kept while the
  // card's default (pixel_art_orientation) is the one it was picked under:
  // a new default in the editor shows at once. null: none picked.
  loadArtOrientation(byDefault) {
    const saved = StorageManager.load(STORAGE_KEYS.ART_ORIENTATION, null, (data) =>
      typeof data?.value === "string",
    );
    return saved && saved.byDefault === byDefault ? saved.value : null;
  },

  saveArtOrientation(value, byDefault) {
    return StorageManager.save(STORAGE_KEYS.ART_ORIENTATION, { value, byDefault });
  },

  // Recent colors storage (array of hex strings)
  // Lists saved by older versions may hold one color in two cases.
  loadRecentColors() {
    return normalizeRecentColors(
      StorageManager.load(STORAGE_KEYS.RECENT_COLORS, [], (data) =>
        Array.isArray(data),
      ),
    );
  },

  saveRecentColors(colors) {
    return StorageManager.save(STORAGE_KEYS.RECENT_COLORS, colors);
  },

  // Tool visibility storage (object mapping tool names to booleans)
  // Tools / actions hidden in this browser by former versions ({name:
  // false}); configs keep them in hidden_tools / hidden_actions now.
  loadToolVisibility() {
    return StorageManager.load(STORAGE_KEYS.TOOL_VISIBILITY, {});
  },

  loadActionVisibility() {
    return StorageManager.load(STORAGE_KEYS.ACTION_VISIBILITY, {});
  },
};
