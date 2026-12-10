/**
 * Shared constants for the Yeelight Cube Draw Card ecosystem.
 *
 * Centralizes grid dimensions, default orders, labels, localStorage keys
 * and color constants used across multiple files.
 */

// --- Grid / Matrix ---
// The drawing is always the landscape matrix, top row first: 20 x 5, or as
// wide as a Cube Matrix of 5 modules or more (5 columns a module, the card's
// _drawWidth); a vertical drawing area only shows it turned (matrix-view.js).
export {
  MATRIX_COLS as GRID_COLS,
  MATRIX_ROWS as GRID_ROWS,
  MATRIX_SIZE,
  MAX_MATRIX_COLS as GRID_MAX_COLS,
} from "./matrix-view.js";
export const OFF_COLOR = "#000000";

// Preview constants shared with the other cards live in matrix-const.js;
// re-exported here so Draw card modules keep a single import.
export {
  BLACK_THRESHOLD,
  PREVIEW_BRIGHTNESS_FLOOR,
  PREVIEW_BRIGHTNESS_GAMMA,
  previewBrightnessScale,
} from "./matrix-const.js";

// --- Default tool & action orders ---
export const DEFAULT_TOOL_ORDER = [
  "colorPicker",
  "eyedropper",
  "pencil",
  "eraser",
  "areaFill",
  "fillAll",
  "undo",
  "rotate",
];

export const DEFAULT_ACTION_ORDER = ["clear", "upload", "save", "apply"];

// The actions' names in the editor ("spacer": an empty slot, for alignment).
export const ACTION_LABELS = {
  clear: "Clear",
  upload: "Upload",
  save: "Save",
  apply: "Apply",
  spacer: "Spacer (empty slot)",
};

// --- localStorage keys ---
// Tools / actions hidden per browser by former versions: read only for
// configs without hidden_tools / hidden_actions (draw_card_tools.js).
export const LS_TOOL_VISIBILITY = "yeelight-tool-visibility";
export const LS_ACTION_VISIBILITY = "yeelight-action-visibility";

// --- Tool config map (icon, label, title) ---
export const TOOL_CONFIG = {
  colorPicker: {
    icon: "mdi:palette",
    label: "Color",
    title: "Pick Color",
  },
  pencil: {
    icon: "mdi:pencil",
    label: "Pencil",
    title: "Pencil (draw pixels)",
  },
  eyedropper: {
    icon: "mdi:eyedropper",
    label: "Pick",
    title: "Eyedropper (pick color from pixel)",
  },
  eraser: {
    icon: "mdi:eraser",
    label: "Eraser",
    title: "Eraser",
  },
  areaFill: {
    icon: "mdi:format-color-fill",
    label: "Fill",
    title: "Area Fill (flood fill)",
  },
  fillAll: {
    icon: "mdi:overscan",
    label: "All",
    title: "Fill All (set all pixels)",
  },
  undo: {
    icon: "mdi:undo",
    label: "Undo",
    title: "Undo",
  },
  rotate: {
    icon: "mdi:phone-rotate-portrait",
    label: "Rotate",
    title: "Rotate the drawing area: landscape, or vertical for a lamp standing on its end",
  },
};

// The Draw card's two section layouts (<yc-sections>): its color sections
// and its pixel-art collections. The option names the editor stores
// (renderSectionLayoutSettings) and the card reads (sectionLayoutFromConfig).
export const COLOR_SECTION_KEYS = Object.freeze({
  layout: "palette_card_mode",
  style: "colors_section_style",
  border: "colors_card_border",
  width: "side_card_width",
  zoom: "side_click_zoom",
  radius: "colors_item_radius",
  buttonShape: "colors_button_shape",
  wrap: "colors_wrap_navigation",
  overlay: "colors_preview_overlay",
  tabIcons: "colors_tab_icons",
  headers: "colors_compact_headers",
});
export const COLOR_SECTION_DEFAULTS = Object.freeze({
  layout: "side",
  border: "auto",
  tabIcons: false,
  headers: true,
});
export const PIXEL_ART_GROUP_KEYS = Object.freeze({
  layout: "pixel_art_groups_layout",
  style: "pixel_art_groups_style",
  border: "pixel_art_groups_border",
  width: "pixel_art_groups_width",
  zoom: "pixel_art_groups_zoom",
  radius: "pixel_art_groups_radius",
  buttonShape: "pixel_art_groups_button_shape",
  wrap: "pixel_art_groups_wrap",
  overlay: "pixel_art_groups_overlay",
  tabIcons: "pixel_art_groups_tab_icons",
  headers: "pixel_art_groups_headers",
});
export const PIXEL_ART_GROUP_DEFAULTS = Object.freeze({
  layout: "tabs",
  border: "auto",
  tabIcons: false,
  headers: true,
});
