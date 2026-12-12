/**
 * Shared Action Button Utilities
 *
 * The button model, style variants and content modes shared by every card
 * (action-button-ui.js renders them with Lit).
 *
 * Features:
 * - Multiple button styles: modern, classic, outline, gradient, icon, pill
 * - Support for icon-only, text-only, and icon+text content modes
 * - Status indicators for import success/error states
 * - Consistent styling and behavior across all cards
 *
 * Usage: include exportImportButtonStyles (or actionButtonStyles) in the
 * card's CSS; render buttons with action-button-ui.js (renderActionButton,
 * and renderExportImportRow for a collection's export / import row).
 */

/**
 * Get CSS classes for action buttons based on style
 * @param {string} type - Button type: 'export', 'import', 'add', 'save', 'randomize', 'power', 'force-refresh'
 * @param {string} style - Button style: 'modern', 'classic', 'outline', 'gradient', 'icon', 'pill'
 * @returns {string} CSS class string
 */
import { contrastInk } from "./color-utils.js";
import { actionButtonStyles } from "./action-button-styles.js";

function getActionButtonClass(type, style = "modern") {
  const TYPE_TO_CLASS = {
    export: "export-btn",
    import: "import-btn",
    add: "add-btn",
    save: "save-btn",
    randomize: "randomize-btn",
    power: "power-btn",
    "force-refresh": "force-refresh-btn",
    clear: "clear-btn",
    upload: "upload-btn",
    apply: "apply-btn",
    tool: "tool-btn",
    "tool-active": "tool-btn tool-active",
  };
  const baseClass = TYPE_TO_CLASS[type] || "import-btn";
  return `${baseClass} btn-style-${resolveActionButtonOptions({ buttonStyle: style }).buttonStyle}`;
}

export const getExportImportButtonClass = getActionButtonClass;

// Defaults for a card whose config leaves the key unset. They must match what
// the card editors display for that unset key.
// General control buttons (`buttons_style` / `buttons_content_mode`).
export const DEFAULT_BUTTON_STYLE = "modern";
export const DEFAULT_BUTTON_CONTENT_MODE = "icon_text";
// The Actions row (`actions_buttons_*`, falling back to `buttons_*`): the
// general buttons' look, the same on every card (Clock, Native Effects, Lamp
// Preview; their editors show it for an unset key).
export const DEFAULT_ACTION_BUTTON_STYLE = DEFAULT_BUTTON_STYLE;
const DEFAULT_ACTION_BUTTON_CONTENT_MODE = DEFAULT_BUTTON_CONTENT_MODE;
// Favourites shown as buttons (`collection_buttons_*`).
export const DEFAULT_COLLECTION_BUTTON_STYLE = "classic";
export const DEFAULT_COLLECTION_BUTTON_CONTENT_MODE = "icon_text";

export const actionButtonStyleChoices = [
  { value: "modern", label: "Modern" },
  { value: "classic", label: "Classic" },
  { value: "outline", label: "Outline" },
  { value: "gradient", label: "Gradient" },
  { value: "icon", label: "Icon" },
  { value: "pill", label: "Pill" },
];

export const actionButtonContentChoices = [
  { value: "icon", label: "Icon" },
  { value: "text", label: "Text" },
  { value: "icon_text", label: "Icon + Text" },
];

// A choice group (one value out of a few: a scroll style, a direction...):
// the shared tab bar, or a row of buttons in any button style
// (action-button-ui.js renderChoiceGroup, renderChoiceGroupSettings).
export const CHOICE_TABS = "tabs";
export const choiceGroupStyleChoices = [
  { value: CHOICE_TABS, label: "Tabs" },
  ...actionButtonStyleChoices,
];
export const tabShapeChoices = [
  { value: "square", label: "Square" },
  { value: "rounded", label: "Rounded" },
  { value: "round", label: "Round" },
];

/**
 * A choice group's style, content and tab shape from the card's config keys,
 * each falling back to its default (an unknown value: the default too).
 * `extraStyles`: styles of its own the group also takes (the orientation
 * arrows' "original").
 */
export function choiceGroupOptions(
  config = {},
  {
    styleKey,
    contentKey,
    shapeKey,
    defaultStyle = CHOICE_TABS,
    defaultContentMode = DEFAULT_BUTTON_CONTENT_MODE,
    extraStyles = [],
  } = {},
) {
  const styles = [...extraStyles, ...choiceGroupStyleChoices];
  const known = (value) => styles.some((choice) => choice.value === value);
  const style = known(config[styleKey])
    ? config[styleKey]
    : known(defaultStyle)
      ? defaultStyle
      : CHOICE_TABS;
  const content = config[contentKey] || defaultContentMode;
  const contentMode =
    style === "icon"
      ? "icon"
      : actionButtonContentChoices.some((choice) => choice.value === content)
        ? content
        : DEFAULT_BUTTON_CONTENT_MODE;
  const shape = tabShapeChoices.some((choice) => choice.value === config[shapeKey])
    ? config[shapeKey]
    : "rounded";
  return { style, contentMode, shape };
}

/**
 * The look of a gallery's tools (its filter and sort, beside the search):
 * choice groups (tabs by default), icons only unless set (they sit on one
 * row with the search field).
 */
export const GALLERY_TOOLS_KEYS = Object.freeze({
  styleKey: "gallery_tools_buttons_style",
  contentKey: "gallery_tools_buttons_content_mode",
  shapeKey: "gallery_tools_tabs_shape",
  defaultContentMode: "icon",
});

export const galleryToolsOptions = (config = {}) => choiceGroupOptions(config, GALLERY_TOOLS_KEYS);

export function resolveActionButtonOptions({
  buttonStyle = DEFAULT_BUTTON_STYLE,
  contentMode = DEFAULT_BUTTON_CONTENT_MODE,
} = {}) {
  if (!actionButtonStyleChoices.some((choice) => choice.value === buttonStyle))
    buttonStyle = DEFAULT_BUTTON_STYLE;
  if (
    !actionButtonContentChoices.some((choice) => choice.value === contentMode)
  )
    contentMode = DEFAULT_BUTTON_CONTENT_MODE;
  return {
    buttonStyle,
    contentMode: buttonStyle === "icon" ? "icon" : contentMode,
  };
}

export function getActionRowClass(options = {}) {
  return `action-row${resolveActionButtonOptions(options).contentMode === "icon" ? " icon-mode" : ""}${options.slotted ? " action-row-slotted" : ""}`;
}

export function modeActionOptions(config = {}) {
  return resolveActionButtonOptions({
    buttonStyle:
      config.actions_buttons_style ||
      config.buttons_style ||
      DEFAULT_ACTION_BUTTON_STYLE,
    contentMode:
      config.actions_buttons_content_mode ||
      config.buttons_content_mode ||
      DEFAULT_ACTION_BUTTON_CONTENT_MODE,
  });
}

export function independentActionConfig(config = {}, defaults = {}) {
  const options = modeActionOptions({ ...defaults, ...config });
  return {
    ...config,
    actions_buttons_style: config.actions_buttons_style || options.buttonStyle,
    actions_buttons_content_mode:
      config.actions_buttons_content_mode || options.contentMode,
  };
}

export function actionButtonModel({
  action = "save",
  buttonStyle,
  contentMode,
  icon = "mdi:content-save-outline",
  label = "Save",
  busy = false,
  busyLabel = "Loading...",
  disabled = false,
  compact = false,
  type = "button",
  title,
  selected,
  role,
  value,
  tabIndex,
  states,
  swatch,
  swatchShape,
  fill,
  dataMode,
} = {}) {
  const options = resolveActionButtonOptions({ buttonStyle, contentMode });
  const stateful = typeof selected === "boolean";
  // A stateful button with on/off states is a single toggle that always shows
  // the current value (12h/24h). Radio groups (no states) show selection.
  const currentValue = stateful && role !== "radio" && Boolean(states);
  const state = currentValue ? states[selected ? "on" : "off"] : undefined;
  // Stateful buttons reuse the shared tool/tool-active appearance so every
  // button style keeps its identity across cards (gradient stays gradient,
  // outline stays outline...). Selected/current = the prominent active look.
  const activeLook = stateful && (Boolean(currentValue) || selected === true);
  const resolvedAction = stateful
    ? activeLook
      ? "tool-active"
      : "tool"
    : action;
  return {
    ...options,
    className: `${getActionButtonClass(resolvedAction, options.buttonStyle)} shared-action-button${stateful ? " action-state" : ""}${currentValue ? " action-value" : ""}${compact ? " action-compact" : ""}${busy ? " action-busy" : ""}${fill ? " btn-fill" : ""}`,
    icon: busy ? "mdi:loading" : state?.icon || icon,
    label: busy ? busyLabel : state?.label || label,
    title: busy ? busyLabel : state?.title || title || state?.label || label,
    disabled: disabled || busy,
    busy,
    selected: stateful && !currentValue ? selected : undefined,
    role: role === "radio" ? "radio" : undefined,
    value,
    tabIndex,
    // A color swatch stands in for the icon (e.g. saved-color buttons).
    swatch: busy ? null : swatch,
    swatchShape,
    // A whole-button fill color with matching contrast ink (color-utils.js).
    fill: busy ? null : fill,
    ink: fill ? contrastInk(fill) : undefined,
    dataMode,
    type: ["button", "submit", "reset"].includes(type) ? type : "button",
  };
}

export function actionButtonGroupModel({
  items,
  value,
  multiple = false,
  ...options
}) {
  const selected = (item) =>
    multiple ? !!item.selected : item.value === value;
  const focusItem =
    items.find((item) => selected(item) && !item.disabled) ||
    items.find((item) => !item.disabled);
  return items.map((item) => ({
    ...options,
    action: "tool",
    ...item,
    selected: selected(item),
    role: multiple ? undefined : "radio",
    tabIndex: multiple || item === focusItem ? 0 : -1,
  }));
}

export function handleActionButtonGroupEvent(event, onChange) {
  const group = event.currentTarget;
  const activate = (button) => {
    if (!button || button.disabled) return;
    if (
      group.getAttribute("role") === "radiogroup" &&
      button.getAttribute("aria-checked") === "true"
    )
      return;
    onChange(button.dataset.value);
  };
  if (event.type === "click") {
    activate(event.target.closest("button[data-value]"));
  } else if (event.type === "keydown") {
    if (group.getAttribute("role") !== "radiogroup") return;
    const keys = [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
    ];
    if (!keys.includes(event.key)) return;
    const buttons = [
      ...group.querySelectorAll("button[data-value]:not(:disabled)"),
    ];
    const index = buttons.indexOf(event.target.closest("button"));
    if (index < 0) return;
    event.preventDefault();
    const backwards = event.key === "ArrowLeft" || event.key === "ArrowUp";
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (index + (backwards ? -1 : 1) + buttons.length) % buttons.length;
    buttons.forEach((button, position) => {
      button.tabIndex = position === next ? 0 : -1;
    });
    buttons[next].focus();
    activate(buttons[next]);
  }
}

// The buttons' CSS (action-button-styles.js), from here as before.
export { actionButtonStyles };

export const exportImportButtonStyles = actionButtonStyles;
