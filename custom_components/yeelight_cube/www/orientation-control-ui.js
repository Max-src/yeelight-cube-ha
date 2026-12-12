import { html, nothing } from "./lib/lit-all.js";
import { renderOrderableList } from "./orderable-list-utils.js";
import { CHOICE_TABS } from "./action-button-utils.js";
import {
  ORIENTATION_CHOICES,
  ORIENTATION_ORDER,
  ORIENTATION_STYLE_KEYS,
  orientationOptions,
  effectDirectionControlModel,
  orientationControlModel,
} from "./orientation-control-utils.js";
import {
  renderActionButton,
  renderChoiceGroup,
  renderChoiceGroupSettings,
} from "./action-button-ui.js";

// A row of arrows ("" without a model). `onClick` receives every click on the
// row; buttons carry their value in data-value. As tabs (the choice groups'
// shared style), the arrows that pick a direction are the tabs and the turns
// (clockwise...) buttons after them.
function renderArrowRow(model, label, onClick, caption = "") {
  if (!model) return "";
  const tabs = model.style === CHOICE_TABS;
  const choices = tabs ? model.buttons.filter((item) => item.selected !== undefined) : [];
  const button = (item) =>
    model.style === "original"
      ? html`<button
          type="button"
          class=${`orient-btn${item.selected ? " active" : ""}`}
          data-value=${item.value}
          title=${item.label}
          aria-label=${item.label}
          aria-pressed=${item.selected === undefined
            ? nothing
            : String(item.selected)}
          ?disabled=${item.disabled}
        >
          ${item.glyph || html`<ha-icon icon=${item.icon}></ha-icon>`}
        </button>`
      : renderActionButton({
          action: "tool",
          buttonStyle: tabs ? "modern" : model.style,
          contentMode: model.contentMode,
          value: item.value,
          label: item.label,
          icon: item.icon,
          selected: item.selected,
          disabled: item.disabled,
        });
  return html`<div
    class="device-orientation-row"
    role="group"
    aria-label=${label}
    @click=${onClick}
  >
    ${caption ? html`<span class="orientation-caption">${caption}</span>` : ""}
    <div class="orientation-buttons">
      ${choices.length
        ? renderChoiceGroup({
            style: CHOICE_TABS,
            contentMode: model.contentMode,
            shape: model.shape,
            label,
            items: choices,
            value: choices.find((item) => item.selected)?.value,
          })
        : ""}${model.buttons.filter((item) => !choices.includes(item)).map(button)}
    </div>
  </div>`;
}

/** The device-orientation row as a Lit template ("" when hidden). */
export function renderOrientationControls(config, current, unavailable, onClick, caption = "") {
  return renderArrowRow(
    orientationControlModel(config, current, unavailable),
    "Device orientation",
    onClick,
    caption,
  );
}

/** The arrows that choose an effect's direction ("" when it has none). */
export function renderEffectDirectionControls(config, directions, current, unavailable, onClick) {
  return renderArrowRow(
    effectDirectionControlModel(config, directions, current, unavailable),
    "Effect direction",
    onClick,
    "Effect direction",
  );
}

export function renderOrientationSettings(config, onChange) {
  const options = orientationOptions(config);
  // orientation_buttons replaces the legacy direction options: they go with
  // the first edit (onChange(key, undefined) removes an option).
  const setButtons = (buttons) => {
    onChange("orientation_buttons", buttons);
    ["orientation_layout", "orientation_half_turn", "orientation_directions"]
      .filter((key) => config[key] !== undefined)
      .forEach((key) => onChange(key, undefined));
  };
  return html`
    ${renderChoiceGroupSettings(config, onChange, ORIENTATION_STYLE_KEYS)}
    <div class="form-row"><label>Available Directions</label></div>
    ${renderOrderableList({
      items: options.buttons,
      available: ORIENTATION_CHOICES.map(({ value }) => value).filter(
        (value) => !options.buttons.includes(value),
      ),
      labelFor: (value) =>
        ORIENTATION_CHOICES.find((choice) => choice.value === value)?.label ||
        value,
      onUpdate: setButtons,
      onReset: () => setButtons([...ORIENTATION_ORDER]),
      addPlaceholder: "Add button",
    })}
  `;
}
