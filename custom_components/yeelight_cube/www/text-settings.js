// The Text card's text settings, each a shared choice group
// (action-button-ui.js renderChoiceGroup: tabs or buttons in any button
// style, one look for the three, text_controls_*):
// - the alignment (left, center, right) of a text that fits the lamp;
// - the scrolling of a text wider than the lamp: Off, or how it scrolls
//   (bounce, loop, re-enter);
// - the scroll speed (slow, normal, fast: seconds per step).
// While a setting does not apply (the text fits: no scroll; it scrolls: no
// alignment; scrolling off: no speed), its row is dimmed, or hidden when the
// card is set so. In rows, or all three in one row (icons only). Mixed into YeelightCubeGradientCard (the Text card).
import { sendPick } from "./send-pick.js";
import { html, nothing, svg } from "./lib/lit-all.js";
import { choiceGroupOptions } from "./action-button-utils.js";
import { renderChoiceGroup } from "./action-button-ui.js";
import { textWidth } from "./font-frame.js";
import { createPendingValue } from "./pending-value.js";

const icon = (body) =>
  html`<svg class="gc-scroll-icon" viewBox="0 0 24 14" width="24" height="14"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** The text settings' look (choiceGroupOptions keys): one for the three. */
export const TEXT_CONTROL_KEYS = Object.freeze({
  styleKey: "text_controls_buttons_style",
  contentKey: "text_controls_buttons_content_mode",
  shapeKey: "text_controls_tabs_shape",
});

/** The alignments (light_services_display set_alignment). */
export const ALIGNMENT_CHOICES = Object.freeze([
  { value: "left", label: "Left", title: "Left: a text that fits starts on the left", icon: "mdi:format-align-left" },
  { value: "center", label: "Center", title: "Center: a text that fits is centered", icon: "mdi:format-align-center" },
  { value: "right", label: "Right", title: "Right: a text that fits ends on the right", icon: "mdi:format-align-right" },
]);

/** Scrolling off. */
export const SCROLL_OFF = "off";

/** The scroll styles (const.SCROLL_STYLES), with their icon. */
export const SCROLL_STYLE_CHOICES = Object.freeze([
  {
    value: "bounce",
    label: "Bounce",
    title: "Bounce: the text goes back and forth",
    // A two-headed arrow: one way, then back.
    icon: icon(svg`<path d="M3 7h18M7 3 3 7l4 4M17 3l4 4-4 4"/>`),
  },
  {
    value: "loop",
    label: "Loop",
    title: "Loop: right to left, the text repeated after a short gap, like a news ticker",
    // A loop: round and round, never stopping.
    icon: icon(svg`<path d="M16 3h1.5a4 4 0 0 1 0 8H6.5a4 4 0 0 1 0-8H12"/><path d="m9.5 0.5-2.5 2.5 2.5 2.5"/>`),
  },
  {
    value: "reenter",
    label: "Re-enter",
    title: "Re-enter: right to left; once the text has left, it comes back in from the right",
    // The lamp (a frame): the text leaves it on the left, comes back in on
    // the right.
    icon: icon(svg`<rect x="7" y="2" width="10" height="10" rx="2"/><path d="M11 7H1M3.5 4.5 1 7l2.5 2.5M23.5 7H19.5M21.5 5 19.5 7l2 2"/>`),
  },
]);

/** The scrolling choices: Off, then the styles. */
export const SCROLL_CHOICES = Object.freeze([
  {
    value: SCROLL_OFF,
    label: "Off",
    title: "Off: a text wider than the lamp stays where it is",
    // A line held between two stops.
    icon: icon(svg`<path d="M6 7h12M3 2v10M21 2v10"/>`),
  },
  ...SCROLL_STYLE_CHOICES,
]);

/** The scroll speeds: seconds per step (set_scroll's interval). */
export const SCROLL_SPEED_CHOICES = Object.freeze([
  { value: "slow", interval: 0.4, label: "Slow", title: "Slow: one step every 0.4 s", icon: "mdi:speedometer-slow" },
  { value: "normal", interval: 0.2, label: "Normal", title: "Normal: one step every 0.2 s", icon: "mdi:speedometer-medium" },
  { value: "fast", interval: 0.1, label: "Fast", title: "Fast: one step every 0.1 s", icon: "mdi:speedometer" },
]);

const sameInterval = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.001;

// Earlier names of the scroll styles (const.LEGACY_SCROLL_STYLES).
const LEGACY_SCROLL_STYLES = Object.freeze({ loop_after_exit: "reenter" });

/** How a text wider than the lamp scrolls: one of the styles (default bounce). */
export const scrollStyleOf = (attrs) => {
  const style = LEGACY_SCROLL_STYLES[attrs?.scroll_style] ?? attrs?.scroll_style;
  return SCROLL_STYLE_CHOICES.some((choice) => choice.value === style) ? style : "bounce";
};

/** The scrolling choice the lamp is on: off, or its style. */
export const scrollChoiceOf = (attrs) =>
  attrs?.scroll_enabled === false ? SCROLL_OFF : scrollStyleOf(attrs);

/** The lamp's alignment (default center). */
export const alignmentOf = (attrs) =>
  ALIGNMENT_CHOICES.some((choice) => choice.value === attrs?.alignment) ? attrs.alignment : "center";

/** The lamp's speed choice, or null for another interval (set on its entity). */
export const scrollSpeedOf = (attrs) =>
  SCROLL_SPEED_CHOICES.find((choice) => sameInterval(choice.interval, attrs?.scroll_speed ?? 0.2))?.value ?? null;

/** The three controls in one row, icons only (text_controls_layout). */
export const textControlsCompact = (config) => config?.text_controls_layout === "compact";

/**
 * Whether a control that does not apply now is hidden (else dimmed):
 * text_controls_hide_idle, or, until it is set, an earlier card's "shown
 * only when it applies" for any of them.
 */
export const hideIdleTextControls = (config = {}) =>
  config.text_controls_hide_idle ??
  (config.alignment_visibility === "fits" ||
    config.scroll_style_visibility === "scrolling" ||
    config.scroll_speed_visibility === "scrolling");

export const TextSettingsMixin = (Base) => class extends Base {
  constructor() {
    super();
    // A pick shows until the lamp reports it (or for 5 s).
    const rerender = () => this.isConnected && this._renderCard();
    this._pendingAlignment = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingScroll = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingSpeed = createPendingValue({ onExpire: rerender, yieldToLamp: true });
  }

  /** The pending text settings, for the card's own bookkeeping. */
  get _textSettingPendings() {
    return [this._pendingAlignment, this._pendingScroll, this._pendingSpeed];
  }

  /** Each lamp update: the picks it reports are no longer pending. */
  _settleTextSettings(attrs) {
    this._pendingAlignment.settle(alignmentOf(attrs));
    this._pendingScroll.settle(scrollChoiceOf(attrs));
    this._pendingSpeed.settle(scrollSpeedOf(attrs));
  }

  /**
   * Whether the lamp's text is wider than the lamp (it scrolls): the lamp's
   * text_scrolls; a text being typed, from the lamp's font (the Font
   * Characters sensor) and the columns it gives a text (text_columns); null
   * without them.
   */
  _textScrolls(attrs) {
    const text = this._textShown?.(attrs) ?? attrs.custom_text ?? "";
    // The lamp's own answer (light_actions_display.text_scrolls: its
    // columns, a Cube Matrix's Matrix modules), for the text it has; a text
    // being typed is measured here.
    if (typeof attrs.text_scrolls === "boolean" && text === (attrs.custom_text ?? ""))
      return attrs.text_scrolls;
    const fonts = this._fontData?.();
    const font = fonts?.maps?.[attrs.font] || fonts?.maps?.basic;
    if (!font) return null;
    return textWidth(text, font, fonts.metrics?.[attrs.font]) > (Number(attrs.text_columns) || 20);
  }

  /** One setting's row: its choice group, dimmed while it does not apply
   * (`idle`); icons only in the compact layout. */
  _textSettingRow(name, label, items, value, onChange, { idle = false } = {}) {
    const options = choiceGroupOptions(this.config || {}, TEXT_CONTROL_KEYS);
    if (textControlsCompact(this.config)) options.contentMode = "icon";
    return html`<div class="gc-text-setting gc-scroll-row${idle ? " gc-scroll-idle" : ""}" data-text-setting=${name}>
      ${renderChoiceGroup({ ...options, label, items, value }, onChange)}
    </div>`;
  }

  /** The text settings the card shows (alignment, scrolling, speed). */
  _textSettingsTemplate() {
    const cfg = this.config || {};
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    const scrolls = this._textScrolls(attrs);
    const scroll = this._pendingScroll.value ?? scrollChoiceOf(attrs);
    const fits = scrolls === false;
    // A setting that does not apply now: dimmed, or hidden when set so.
    const hideIdle = hideIdleTextControls(cfg);
    const rows = [];
    const add = (shown, idle, ...row) => {
      if (shown && !(idle && hideIdle)) rows.push(this._textSettingRow(...row, { idle }));
    };
    // A text that scrolls is not aligned (unless its scrolling is off).
    add(
      cfg.show_alignment !== false, scrolls === true && scroll !== SCROLL_OFF,
      "alignment", "Text alignment", ALIGNMENT_CHOICES,
      this._pendingAlignment.value ?? alignmentOf(attrs),
      (value) => this._sendTextSetting(this._pendingAlignment, value, alignmentOf(attrs),
        () => this.callServiceOnTargetEntities("set_alignment", { alignment: value }, { coalesce: "alignment" })),
    );
    add(
      cfg.show_scroll_style !== false, fits,
      "scroll", "Text scrolling", SCROLL_CHOICES, scroll,
      (value) => this._selectScroll(value, attrs),
    );
    add(
      cfg.show_scroll_speed !== false, fits || scroll === SCROLL_OFF,
      "speed", "Scroll speed", SCROLL_SPEED_CHOICES,
      this._pendingSpeed.value ?? scrollSpeedOf(attrs),
      (value) => {
        const { interval } = SCROLL_SPEED_CHOICES.find((choice) => choice.value === value);
        this._sendTextSetting(this._pendingSpeed, value, scrollSpeedOf(attrs),
          () => this.callServiceOnTargetEntities("set_scroll", { interval }, { coalesce: "scroll-speed" }));
      },
    );
    if (!rows.length) return nothing;
    return html`<div class="gc-text-settings${textControlsCompact(cfg) ? " gc-text-compact" : ""}">${rows}</div>`;
  }

  /** Off, or a style (scrolling on in that style), sent to every lamp. */
  _selectScroll(value, attrs) {
    // Read when picked, not when drawn: an Off picked just before (not yet
    // reported by the lamp) still needs scrolling turned back on.
    const lamp = this._hass?.states?.[this._primaryEntity()]?.attributes || attrs;
    const off = (this._pendingScroll.value ?? scrollChoiceOf(lamp)) === SCROLL_OFF || lamp.scroll_enabled === false;
    this._sendTextSetting(this._pendingScroll, value, scrollChoiceOf(lamp), async () => {
      if (value === SCROLL_OFF) {
        await this.callServiceOnTargetEntities("set_scroll", { enabled: false }, { coalesce: "scroll" });
        return;
      }
      if (value !== scrollStyleOf(lamp))
        await this.callServiceOnTargetEntities("set_scroll_style", { style: value }, { coalesce: "scroll-style" });
      if (off)
        await this.callServiceOnTargetEntities("set_scroll", { enabled: true }, { coalesce: "scroll" });
    });
  }

  /**
   * A setting picked: shown at once (pending until the lamp reports it),
   * sent by `send`; a failed command shows the lamp's value again.
   */
  async _sendTextSetting(pending, value, current, send) {
    if (value === (pending.value ?? current)) return;
    await sendPick(pending, value, send, {
      shown: () => this.requestUpdate(),
      render: () => this._renderCard(),
      label: "a text setting",
    });
  }
};
