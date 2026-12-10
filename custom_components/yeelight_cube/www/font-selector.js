// Font selector of the Text card: every font as a tile showing the lamp's
// own text in it, with its colors, laid out as the lamp lays it out
// (spacing, alignment), so a font is seen before it is picked. Drawn in the
// browser from the Font Characters sensor (font_maps, font_metrics), through
// the shared gallery (collection-gallery.js), with the color modes' gallery
// settings (one layout, size, pagination... for both). Mixed into
// YeelightCubeGradientCard.
import { html, nothing } from "./lib/lit-all.js";
import { lookupNativeClockFont } from "./clock-preview-utils.js";
import { previewContext } from "./preview-context.js";
import { VISIBILITY_KEYS, visibleItems } from "./visible-items.js";
import { PREVIEW_SELECTOR_STYLES } from "./selector-shared-styles.js";
import { SUPERSEDED } from "./card-command-controller.js";
import { valueKey } from "./card-base.js";
import { itemLabel } from "./card-config.js";
import { lampShowsText } from "./text-input.js";
import {
  FONT_NAMES,
  FONT_SAMPLE_TEXT,
  fontFrame,
  fontLabel,
} from "./font-frame.js";

/** Whether the card shows its color mode and font selectors at all. */
export const selectorsShown = (config) => config?.show_selectors !== false;

// A backend frame (bottom row first, `width` columns) as the gallery draws
// it (top row first).
function topRowFirst(colors, width) {
  const rows = Math.round(colors.length / width) || 5;
  const out = [];
  for (let row = rows - 1; row >= 0; row--)
    for (let col = 0; col < width; col++) out.push(colors[row * width + col]);
  return out;
}

export const FontSelectorMixin = (Base) => class extends Base {
  /** The fonts shown, in order (the editor's list). */
  _orderedFonts() {
    return visibleItems(FONT_NAMES, (font) => font, this.config, VISIBILITY_KEYS.fonts);
  }

  /** Every font's glyphs and spacing (the Font Characters sensor). */
  _fontData() {
    const states = this._hass?.states;
    if (!states) return null;
    this._fontSensorCache = lookupNativeClockFont(
      states,
      this._fontSensorCache,
      this._hass.entities,
    );
    const attrs = this._fontSensorCache.state?.attributes;
    return attrs?.font_maps
      ? { maps: attrs.font_maps, metrics: attrs.font_metrics || {} }
      : null;
  }

  /** The font shown: the one just picked, else the lamp's. */
  _currentFont() {
    return (
      this._pendingFont.value ??
      this._hass?.states?.[this._primaryEntity()]?.attributes?.font ??
      null
    );
  }

  /** The font selector is shown (with the color modes, or alone). */
  _fontSelectorShown() {
    return selectorsShown(this.config) && this.config?.show_font_selector !== false;
  }

  /**
   * The active font's chip beside the active mode's (show_active_mode_label),
   * named as the gallery names it (item_labels), while the fonts are shown.
   */
  _activeFontLabel() {
    const font = this._currentFont();
    if (!font || !this._fontSelectorShown()) return nothing;
    return html`<div class="gc-active-mode-label gc-active-font-label" title="Currently active font">
      <span class="gc-aml-dot"></span>
      <span class="gc-aml-text">${itemLabel(this.config, font, fontLabel(font))}</span>
    </div>`;
  }

  /** The font selector shows tiles (drawn by the backend). */
  _fontTilesShown() {
    return (
      this._fontSelectorShown() &&
      PREVIEW_SELECTOR_STYLES.includes(this._getModeSelectorStyle())
    );
  }

  /**
   * The fonts as gallery items: each one's tile is what the lamp shows in
   * it (its text, mode, colors, angle, alignment, background and scroll
   * position: the backend's font_previews, like the mode previews); until
   * they arrive, or without a text, the text (or a sample) drawn here.
   * `meta` says whether it fits or scrolls. The same array while nothing
   * they show changed.
   */
  _fontItems() {
    const data = this._fontData();
    const stateObj = this._hass?.states?.[this._primaryEntity()];
    if (!data || !stateObj) return [];
    const attrs = stateObj.attributes;
    const text = attrs.custom_text || FONT_SAMPLE_TEXT;
    // A Cube Matrix wider than a Cube Lite: its columns (matrix_columns).
    const width = Math.max(20, Number(attrs.matrix_columns) || 0);
    const style = this._getModeSelectorStyle();
    const fonts = this._orderedFonts().filter((font) => data.maps[font]);
    const context = previewContext(attrs, { frame: "drawing" });
    // The backend's tiles (the lamp's own frames), when it has a text.
    const previews = attrs.custom_text ? this._previewCache().data : null;
    const drawn = previews?.font_previews || null;
    const key = [
      drawn ? valueKey(drawn) : "",
      text,
      JSON.stringify(attrs.text_colors),
      JSON.stringify(attrs.background_color),
      attrs.alignment,
      width,
      style,
      fonts.join(","),
      attrs.scroll_enabled,
      JSON.stringify([attrs.device_orientation, attrs.matrix_modules]),
    ].join("|");
    if (this._fontItemsKey === key && this._fontItemsMaps === data.maps)
      return this._fontItemsCache;
    const preview = PREVIEW_SELECTOR_STYLES.includes(style);
    const background = Array.isArray(attrs.background_color)
      ? attrs.background_color
      : [0, 0, 0];
    const items = fonts.map((font) => {
      const label = fontLabel(font);
      const item = { dataMode: font, name: label, title: label, label };
      if (!preview) return item;
      const frame = fontFrame(data.maps[font], data.metrics[font], text, attrs.text_colors, {
        width,
        alignment: attrs.alignment || "center",
        background,
      });
      return {
        ...item,
        colorData: drawn?.[font]
          ? topRowFirst(drawn[font], previews.cols || width)
          : frame.colorData,
        context,
        meta: frame.fits
          ? `Fits: ${frame.width} of ${width} columns`
          : attrs.scroll_enabled === false
            ? `Too wide: ${frame.width} columns`
            : `Scrolls: ${frame.width} columns`,
      };
    });
    this._fontItemsKey = key;
    this._fontItemsMaps = data.maps;
    this._fontItemsCache = items;
    return items;
  }

  /** The font selector under its title (`content`: _fontSelectorContent). */
  _fontSelectorTemplate(content = this._fontSelectorContent()) {
    if (!content) return nothing;
    return html`<div class="font-section">
      <div class="gc-section-title">Font</div>
      ${content}
    </div>`;
  }

  /**
   * The font selector's gallery and hint, without a title (the shared
   * section layouts give it theirs), or null when it is off.
   */
  _fontSelectorContent() {
    if (!this._fontSelectorShown()) return null;
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    // The lamp shows its font with a text only (not a whole-panel color,
    // a clock, an effect or a drawing).
    const showsText =
      lampShowsText(attrs) && !(this._pendingPanel.value ?? attrs.full_panel);
    return html`<div class="font-section">
      <yc-collection-gallery
        class="font-gallery"
        .config=${this.config}
        .memory=${this._galleryMemory("fonts")}
        .items=${this._fontItems()}
        .active=${this._currentFont()}
        searchLabel="Search fonts"
        actionLabel="Use this font"
        emptyLabel="Waiting for the Font Characters sensor."
        .onSelect=${(font) => this._selectFont(font)}
      ></yc-collection-gallery>
      ${showsText
        ? nothing
        : html`<div class="gc-font-hint">The lamp shows the font when it displays text.</div>`}
    </div>`;
  }

  /**
   * A font picked: shown at once and sent to every lamp of the card; quick
   * successive picks only send the latest one.
   */
  async _selectFont(font) {
    this._pendingFont.hold(font);
    this.requestUpdate();
    try {
      const result = await this.callServiceOnTargetEntities(
        "set_font",
        { font },
        { coalesce: "font" },
      );
      if (result === SUPERSEDED) return;
      if (this._pendingFont.value === font) this._pendingFont.set(font);
      this._renderCard();
      // The mode previews are drawn in the lamp's font: new ones at once.
      this._loadPreviews().catch(() => {});
    } catch (error) {
      console.error("Error changing font:", error);
      if (this._pendingFont.value === font) this._pendingFont.clear();
      this._renderCard();
    }
  }
};
