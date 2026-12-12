// The Text card's colors: the text's colors (the color modes' gradient,
// set_text_colors) and the background around it (set_background_color),
// each a swatch that opens the cards' color picker (color-picker-utils.js,
// as the Color List card's: the swatch follows the color being chosen, the
// lamp gets the one picked); the text's swatches are dragged to reorder
// them (reorder-drag.js); + adds a color, − removes the last one. A pick
// shows at once, until the lamp reports it. Mixed into
// YeelightCubeGradientCard (the Text card).
import { html, nothing } from "./lib/lit-all.js";
import { renderActionButton } from "./action-button-ui.js";
import { createPendingValue } from "./pending-value.js";
import { PICK_SENT, sendPick } from "./send-pick.js";
import { valueKey } from "./card-base.js";
import { openColorPicker } from "./color-picker-utils.js";
import { hexToRgb } from "./color-utils.js";
import { startReorderDrag } from "./reorder-drag.js";

/** The most colors the card offers (the lamp takes more: palettes). */
export const MAX_TEXT_COLORS = 16;

const toHex = (rgb) =>
  `#${(Array.isArray(rgb) ? rgb : [0, 0, 0])
    .slice(0, 3)
    .map((channel) => Math.max(0, Math.min(255, Number(channel) || 0)).toString(16).padStart(2, "0"))
    .join("")}`;


/** The lamp's text colors (at least one). */
export const textColorsOf = (attrs) =>
  Array.isArray(attrs?.text_colors) && attrs.text_colors.length ? attrs.text_colors : [[255, 255, 255]];

/** The lamp's background (black by default). */
export const backgroundOf = (attrs) =>
  Array.isArray(attrs?.background_color) ? attrs.background_color : [0, 0, 0];

export const TextColorsMixin = (Base) => class extends Base {
  constructor() {
    super();
    const rerender = () => this.isConnected && this._renderCard();
    // Settled with the lamp's colors by content (valueKey).
    const matches = (lampKey, value) => lampKey === valueKey(value);
    this._pendingColors = createPendingValue({ onExpire: rerender, yieldToLamp: true, matches });
    this._pendingBackground = createPendingValue({ onExpire: rerender, yieldToLamp: true, matches });
  }

  /** The pending colors, for the card's own bookkeeping. */
  get _textColorPendings() {
    return [this._pendingColors, this._pendingBackground];
  }

  /** Each lamp update: the colors it reports are no longer pending. */
  _settleTextColors(attrs) {
    this._pendingColors.settle(valueKey(textColorsOf(attrs)));
    this._pendingBackground.settle(valueKey(backgroundOf(attrs)));
  }

  /** The colors row, or nothing when it is off (show_text_colors). */
  _textColorsTemplate() {
    const cfg = this.config || {};
    if (cfg.show_text_colors === false) return nothing;
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    const colors = this._pendingColors.value ?? textColorsOf(attrs);
    const background = this._pendingBackground.value ?? backgroundOf(attrs);
    // Neutral (the tool look): colored like add / clear, they would read
    // as two more swatches.
    const button = (action, icon, label, onClick, disabled) =>
      renderActionButton({
        action: "tool",
        buttonStyle: "icon",
        contentMode: "icon",
        compact: true,
        icon,
        label,
        disabled,
        onClick,
      });
    const swatch = (color, label, onPick, extra = {}) => html`<button
      type="button"
      class="gc-color-swatch"
      style=${`background:${toHex(color)}`}
      title=${`${label}: ${toHex(color)}`}
      aria-label=${`${label}: ${toHex(color)}`}
      @click=${(event) => this._pickColor(event.currentTarget, color, onPick)}
      @pointerdown=${extra.onPointerDown}
    ></button>`;
    return html`<div class="gc-colors" role="group" aria-label="Colors">
      <div class="gc-color-list">
        ${colors.map((color, index) =>
          swatch(
            color,
            `Text color ${index + 1}`,
            (picked, done) => {
              const next = colors.map((one, at) => (at === index ? picked : one));
              done ? this._sendColors(next) : this._showColors(next);
            },
            { onPointerDown: (event) => this._dragColor(event, colors) },
          ),
        )}
        ${button("add", "mdi:plus", "Add a color", () => this._sendColors([...colors, colors[colors.length - 1]]), colors.length >= MAX_TEXT_COLORS)}
        ${button("clear", "mdi:minus", "Remove the last color", () => this._sendColors(colors.slice(0, -1)), colors.length <= 1)}
      </div>
      ${cfg.show_background_color === false
        ? nothing
        : html`<div class="gc-background">
            <span class="gc-background-label">Background</span>
            ${swatch(background, "Background", (picked, done) =>
              done ? this._sendBackground(picked) : this._showBackground(picked))}
          </div>`}
    </div>`;
  }

  /**
   * The cards' color picker on a swatch: `onPick(rgb, done)` while a color
   * is being chosen (done false: shown only) and once it is picked (done
   * true: sent).
   */
  _pickColor(anchor, color, onPick) {
    const view = anchor.ownerDocument.defaultView;
    const bounds = anchor.getBoundingClientRect();
    let picked = false;
    const apply = (done) => (hex) => {
      if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
      picked ||= done;
      onPick(hexToRgb(hex), done);
    };
    openColorPicker(this, {
      value: toHex(color),
      pageX: bounds.left + view.scrollX,
      pageY: bounds.bottom + view.scrollY,
      onInput: apply(false),
      onChange: apply(true),
      // Closed without a pick (Escape, a click away): the lamp's color again.
      onClose: () => {
        if (!picked) this._cancelColorPick();
      },
    });
  }

  /** A text color being dragged to its place: the new order sent. */
  _dragColor(event, colors) {
    const item = event.currentTarget;
    if (event.pointerType === "mouse") event.preventDefault(); // no text selection
    startReorderDrag(event, {
      item,
      items: () => [...item.parentElement.querySelectorAll(".gc-color-swatch")],
      onDrop: (order) => this._sendColors(order.map((index) => colors[index])),
    });
  }

  /** A color chosen but not picked: the pending ones shown while choosing
   * are dropped (a pick being sent keeps its own). */
  _cancelColorPick() {
    for (const pending of this._textColorPendings)
      if (pending.choosing) {
        pending.choosing = false;
        pending.clear();
      }
    this._renderCard();
  }

  /** Colors being chosen: shown, not sent yet. */
  _showColors(colors) {
    this._pendingColors.hold(colors);
    this._pendingColors.choosing = true;
    this._renderCard();
  }

  _showBackground(color) {
    this._pendingBackground.hold(color);
    this._pendingBackground.choosing = true;
    this._renderCard();
  }

  /** The text colors to every lamp of the card (shown at once). */
  async _sendColors(colors) {
    const result = await sendPick(
      this._pendingColors,
      colors,
      () => this.callServiceOnTargetEntities("set_text_colors", { text_colors: colors }, { coalesce: "text-colors" }),
      this._colorPickOptions("the colors"),
    );
    // The previews are drawn in the colors: new ones at once.
    if (result === PICK_SENT) this._loadPreviews?.().catch(() => {});
  }

  /** The background to every lamp of the card (shown at once). */
  async _sendBackground(color) {
    const result = await sendPick(
      this._pendingBackground,
      color,
      () => this.callServiceOnTargetEntities("set_background_color", { color }, { coalesce: "background" }),
      this._colorPickOptions("the background"),
    );
    if (result === PICK_SENT) this._loadPreviews?.().catch(() => {});
  }

  _colorPickOptions(label) {
    // Sent: no longer only being chosen.
    this._pendingColors.choosing = this._pendingBackground.choosing = false;
    const render = () => this._renderCard();
    return { shown: render, render, same: (a, b) => valueKey(a) === valueKey(b), label };
  }
};
