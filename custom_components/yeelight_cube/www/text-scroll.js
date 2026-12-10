// The Text card's scroll style: how a text wider than the lamp scrolls
// (bounce, loop, loop after exit), on the shared tab bar with an icon each.
// Shown always, or only while the text is wider than the lamp; while it
// fits, a line says it does not scroll. Mixed into YeelightCubeGradientCard
// (the Text card).
import { html, nothing, svg } from "./lib/lit-all.js";
import { tabBar } from "./tab-bar.js";
import { textWidth } from "./font-frame.js";

const icon = (body) =>
  html`<svg class="gc-scroll-icon" viewBox="0 0 24 14" width="24" height="14"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** The scroll styles (const.SCROLL_STYLES), with their icon. */
export const SCROLL_STYLE_CHOICES = Object.freeze([
  {
    key: "bounce",
    label: "Bounce",
    title: "Bounce: the text goes back and forth",
    // A two-headed arrow: one way, then back.
    icon: icon(svg`<path d="M3 7h18M7 3 3 7l4 4M17 3l4 4-4 4"/>`),
  },
  {
    key: "loop",
    label: "Loop",
    title: "Loop: right to left, the text repeated after a short gap, like a news ticker",
    // A loop: round and round, never stopping.
    icon: icon(svg`<path d="M16 3h1.5a4 4 0 0 1 0 8H6.5a4 4 0 0 1 0-8H12"/><path d="m9.5 0.5-2.5 2.5 2.5 2.5"/>`),
  },
  {
    key: "loop_after_exit",
    label: "Loop after exit",
    title: "Loop after exit: right to left, coming back from the right once it has left",
    // The lamp (a frame): the text leaves it on the left, comes back in on
    // the right.
    icon: icon(svg`<rect x="7" y="2" width="10" height="10" rx="2"/><path d="M11 7H1M3.5 4.5 1 7l2.5 2.5M23.5 7H19.5M21.5 5 19.5 7l2 2"/>`),
  },
]);

/** How a text wider than the lamp scrolls: one of the styles (default bounce). */
export const scrollStyleOf = (attrs) =>
  SCROLL_STYLE_CHOICES.some((choice) => choice.key === attrs?.scroll_style)
    ? attrs.scroll_style
    : "bounce";

export const TextScrollMixin = (Base) => class extends Base {
  /**
   * Whether the lamp's text is wider than the lamp (it scrolls), from the
   * lamp's font (the Font Characters sensor); null without the fonts.
   */
  _textScrolls(attrs) {
    const fonts = this._fontData?.();
    const font = fonts?.maps?.[attrs.font] || fonts?.maps?.basic;
    if (!font) return null;
    const text = this._textShown?.(attrs) ?? attrs.custom_text ?? "";
    const width = Math.max(20, Number(attrs.matrix_columns) || 0);
    return textWidth(text, font, fonts.metrics?.[attrs.font]) > width;
  }

  /** The scroll style buttons, or nothing (off, or hidden while the text fits). */
  _scrollStyleTemplate() {
    const cfg = this.config || {};
    if (cfg.show_scroll_style === false) return nothing;
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    const scrolls = this._textScrolls(attrs);
    if (scrolls === false && cfg.scroll_style_visibility === "scrolling") return nothing;
    const note =
      attrs.scroll_enabled === false
        ? "Scrolling is off for this lamp (its Text scroll switch)."
        : scrolls === false
          ? "The text fits the lamp: it does not scroll."
          : null;
    return html`<div class="gc-scroll-row">
      ${tabBar({
        tabs: SCROLL_STYLE_CHOICES,
        active: this._pendingScrollStyle.value ?? scrollStyleOf(attrs),
        onSelect: (style) => this._selectScrollStyle(style),
        shape: cfg.scroll_style_shape || "rounded",
        content: cfg.scroll_style_content || "icon_text",
        label: "Text scroll style",
        className: note ? "gc-scroll-idle" : "",
      })}
      ${note ? html`<div class="gc-scroll-hint">${note}</div>` : nothing}
    </div>`;
  }

  /** A scroll style picked: shown at once and sent to every lamp of the card. */
  async _selectScrollStyle(style) {
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    if (style === (this._pendingScrollStyle.value ?? scrollStyleOf(attrs))) return;
    this._pendingScrollStyle.hold(style);
    this.requestUpdate();
    try {
      await this.callServiceOnTargetEntities("set_scroll_style", { style }, { coalesce: "scroll-style" });
      if (this._pendingScrollStyle.value === style) this._pendingScrollStyle.set(style);
    } catch (error) {
      console.error("Error changing the scroll style:", error);
      if (this._pendingScrollStyle.value === style) this._pendingScrollStyle.clear();
    }
    this._renderCard();
  }
};
