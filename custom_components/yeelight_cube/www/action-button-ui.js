import { html, nothing } from "./lib/lit-all.js";
import { createButtonGroup } from "./button-group-utils.js";
import { tabBar } from "./tab-bar.js";
import {
  actionButtonModel,
  actionButtonStyleChoices,
  actionButtonContentChoices,
  resolveActionButtonOptions,
  getActionRowClass,
  getExportImportButtonClass,
  actionButtonGroupModel,
  handleActionButtonGroupEvent,
  CHOICE_TABS,
  choiceGroupOptions,
  choiceGroupStyleChoices,
  tabShapeChoices,
} from "./action-button-utils.js";

export function renderActionRow(content, options = {}) {
  return html`<div class=${getActionRowClass(options)}>${content}</div>`;
}

/**
 * The export / import row of a card's own collection (palettes, pixel
 * arts): the same buttons, tooltips and import status on every card. ""
 * when both buttons are hidden (the row then takes no room).
 *
 * @param {Object} options
 * @param {string} options.noun - what is exported ("palettes", "pixel arts")
 * @param {boolean} [options.showExport=true]
 * @param {boolean} [options.showImport=true]
 * @param {string} [options.buttonStyle="modern"]
 * @param {string} [options.contentMode="icon_text"] - icon with the icon style
 * @param {"success"|"error"|null} [options.importStatus] - the last import
 * @param {Function} options.onExport
 * @param {Function} options.onImport
 */
export function renderExportImportRow({
  noun,
  showExport = true,
  showImport = true,
  buttonStyle = "modern",
  contentMode = "icon_text",
  importStatus = null,
  onExport,
  onImport,
}) {
  if (!showExport && !showImport) return "";
  const mode = buttonStyle === "icon" ? "icon" : contentMode;
  const button = (action, icon, label, title, onClick, status = null) => html`<button
    class=${getExportImportButtonClass(action, buttonStyle)}
    data-action=${action}
    title=${title}
    aria-label=${title}
    @click=${onClick}
  >
    ${renderActionButtonContent(icon, label, mode, !!status, status)}
  </button>`;
  return html`<div class=${getActionRowClass({ buttonStyle, contentMode: mode })}>
    ${showExport
      ? button("export", "mdi:download", "Export", `Export ${noun} to a JSON file`, onExport)
      : nothing}
    ${showImport
      ? button("import", "mdi:upload", "Import", `Import ${noun} from a JSON file`, onImport, importStatus)
      : nothing}
  </div>`;
}

/**
 * A button's icon/swatch and label as a Lit template: labels (favourite and
 * preset names) are bound as text, never parsed as HTML. A status button
 * (isStatus) shows a success/error icon and text instead.
 */
export function renderActionButtonContent(
  icon,
  text,
  contentMode = "icon_text",
  isStatus = false,
  statusType = null,
  swatch = null,
  swatchShape = null,
) {
  if (isStatus) {
    const success = statusType === "success";
    icon = success ? "mdi:check" : "mdi:alert-circle";
    text = success ? "Success!" : "Error!";
    swatch = null;
  }
  const shape =
    swatchShape === "square"
      ? " btn-swatch-square"
      : swatchShape === "round"
        ? " btn-swatch-round"
        : "";
  const visual = swatch
    ? html`<span class=${`btn-swatch${shape}`} style=${`background:${swatch}`}></span>`
    : iconTemplate(icon);
  switch (contentMode) {
    case "icon":
      return visual;
    case "text":
      return text;
    case "icon_text":
    default:
      return html`${visual}<span class="btn-text">${text}</span>`;
  }
}

// options.extraClass / activeMode / favourite: the shared gallery's marks
// (gc-pending, the active outline, the favourite star).
export function renderActionButton(options = {}) {
  const model = actionButtonModel(options);
  return html`<button
    type=${model.type}
    class=${options.extraClass ? `${model.className} ${options.extraClass}` : model.className}
    data-active-mode=${options.activeMode ? "true" : nothing}
    data-favourite=${options.favourite ? "true" : nothing}
    title=${model.title}
    aria-label=${model.title}
    aria-busy=${String(model.busy)}
    style=${model.fill
      ? `--btn-fill:${model.fill};--btn-ink:${model.ink}`
      : nothing}
    role=${model.role ?? nothing}
    aria-checked=${model.role === "radio" && model.selected !== undefined
      ? String(model.selected)
      : nothing}
    aria-pressed=${model.role !== "radio" && model.selected !== undefined
      ? String(model.selected)
      : nothing}
    data-value=${model.value ?? nothing}
    data-mode=${options.dataMode ?? nothing}
    tabindex=${model.tabIndex ?? nothing}
    ?disabled=${model.disabled}
    @click=${options.onClick}
  >
    ${renderActionButtonContent(
      model.icon,
      model.label,
      model.contentMode,
      false,
      null,
      model.swatch,
      model.swatchShape,
    )}
  </button>`;
}

export function renderActionButtonGroup(options, onChange) {
  return html`<div
    class="shared-button-group ${getActionRowClass(options)}"
    role=${options.multiple ? "group" : "radiogroup"}
    aria-label=${options.label}
    @click=${(event) => handleActionButtonGroupEvent(event, onChange)}
    @keydown=${(event) => handleActionButtonGroupEvent(event, onChange)}
  >
    ${actionButtonGroupModel(options).map(renderActionButton)}
  </div>`;
}

/** An icon: an mdi name as <ha-icon>, or a template of its own (an SVG). */
export const iconTemplate = (icon) =>
  typeof icon === "string" ? html`<ha-icon icon=${icon}></ha-icon>` : icon;

/**
 * A choice group (one value out of a few) in its style
 * (action-button-utils.js choiceGroupOptions): the shared tab bar, or a row of
 * buttons in a button style. Every choice group of the cards renders here, so
 * they all take the same styles.
 *
 * @param {Object} p
 * @param {string} p.style - "tabs" or a button style (actionButtonStyleChoices)
 * @param {string} [p.contentMode] - "icon", "text" or "icon_text"
 * @param {string} [p.shape] - the tabs' shape: "rounded", "round" or "square"
 * @param {string} p.label - what it chooses, for assistive technology
 * @param {Array<{value: string, label: string, icon?: *, title?: string, disabled?: boolean}>} p.items
 *   `icon`: an mdi name or a template
 * @param {string} p.value - the chosen value (none of them: nothing chosen)
 * @param {Function} [onChange] - (value) when another is picked. Tabs
 *   without it leave a click to the caller's handler around them (each tab
 *   carries its value in data-value), as the orientation arrows do.
 */
export function renderChoiceGroup(
  { style, contentMode = "icon_text", shape = "rounded", label, items, value },
  onChange,
) {
  if (style === CHOICE_TABS)
    return tabBar({
      tabs: items.map((item) => ({
        key: item.value,
        label: item.label,
        icon: item.icon ? iconTemplate(item.icon) : undefined,
        title: item.title,
        disabled: item.disabled,
      })),
      active: value,
      noneActive: true,
      onSelect: onChange
        ? (key) => key !== value && onChange(key)
        : undefined,
      shape,
      content: contentMode,
      label,
      className: "yc-choice-tabs",
    });
  return renderActionButtonGroup(
    { buttonStyle: style, contentMode, label, items, value },
    onChange,
  );
}

/**
 * A choice group's settings in a card's editor: its style (Tabs or a button
 * style), what its buttons show, and the tabs' shape. The keys and defaults
 * are choiceGroupOptions's; without a contentKey, no Content Mode (the
 * group shows icons only).
 */
export function renderChoiceGroupSettings(config, onChange, keys = {}) {
  const options = choiceGroupOptions(config, keys);
  const row = (label, key, choices, value) => html`<div class="form-row">
    <label>${label}</label>
    ${createButtonGroup(choices, value, (event) =>
      onChange(key, event.currentTarget.dataset.value),
    )}
  </div>`;
  return html`
    ${row("Buttons Style", keys.styleKey, [...(keys.extraStyles || []), ...choiceGroupStyleChoices], options.style)}
    ${(keys.extraStyles || []).some((choice) => choice.value === options.style) ||
    options.style === "icon" ||
    !keys.contentKey
      ? nothing
      : row("Content Mode", keys.contentKey, actionButtonContentChoices, options.contentMode)}
    ${options.style === CHOICE_TABS
      ? row("Tab Shape", keys.shapeKey, tabShapeChoices, options.shape)
      : nothing}
  `;
}

export function renderActionButtonSettings(
  config,
  onChange,
  {
    styleKey = "buttons_style",
    contentKey = "buttons_content_mode",
    defaultStyle = "modern",
    defaultContentMode = "icon_text",
  } = {},
) {
  const options = resolveActionButtonOptions({
    buttonStyle: config[styleKey] || defaultStyle,
    contentMode: config[contentKey] || defaultContentMode,
  });
  return html`
    <div class="form-row">
      <label>Buttons Style</label>
      ${createButtonGroup(
        actionButtonStyleChoices,
        options.buttonStyle,
        (event) => onChange(styleKey, event.currentTarget.dataset.value),
      )}
    </div>
    ${options.buttonStyle !== "icon"
      ? html`<div class="form-row">
          <label>Content Mode</label>
          ${createButtonGroup(
            actionButtonContentChoices,
            options.contentMode,
            (event) => onChange(contentKey, event.currentTarget.dataset.value),
          )}
        </div>`
      : ""}
  `;
}
