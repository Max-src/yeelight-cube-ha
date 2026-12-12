// Font selector of the Text card: every font as a tile showing the lamp's
// own text in it, with its colors, laid out as the lamp lays it out
// (spacing, alignment), so a font is seen before it is picked. Drawn in the
// browser from the Font Characters sensor (font_maps, font_metrics), through
// the shared gallery (collection-gallery.js), with the color modes' gallery
// settings (one layout, size, pagination... for both). Mixed into
// YeelightCubeGradientCard.
import { PICK_SENT, sendPick } from "./send-pick.js";
import { html, nothing } from "./lib/lit-all.js";
import { lookupNativeClockFont } from "./clock-preview-utils.js";
import { previewContext } from "./preview-context.js";
import { VISIBILITY_KEYS, visibleItems } from "./visible-items.js";
import { PREVIEW_SELECTOR_STYLES } from "./selector-shared-styles.js";
import { itemLabel } from "./card-config.js";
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
   * The active font's name for its label (show_active_font_label), as the
   * gallery names it (item_labels); none without one.
   */
  _activeFontName() {
    const font = this._currentFont();
    return font ? itemLabel(this.config, font, fontLabel(font)) : "";
  }

  /**
   * New font tiles painted in place, without rendering the card (they come
   * at the steps of a scrolling text). Grouped as Preview Hover, the
   * gallery is drawn in that layout's own shadow root. Returns whether it
   * is drawn (false: another tab, or not yet: the card's render reads them).
   */
  _refreshFontGallery() {
    // Not shown: nothing to paint (true: no render needed for them).
    if (!this._fontTilesShown()) return true;
    const selector = "yc-collection-gallery.font-gallery";
    const root = this.shadowRoot;
    const gallery =
      root?.querySelector(selector) ??
      root?.querySelector("yc-preview-hover")?.shadowRoot?.querySelector(selector);
    if (!gallery) return false;
    gallery.items = this._fontItems();
    return true;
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
   * `meta` says whether it fits or scrolls (show_font_fit). The same array while nothing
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
    // The backend's tiles by identity: a new set is a new object
    // (gradient-preview-store.js), no need to compare their colors.
    const key = [
      text,
      JSON.stringify(attrs.text_colors),
      JSON.stringify(attrs.background_color),
      attrs.alignment,
      width,
      style,
      fonts.join(","),
      attrs.scroll_enabled,
      JSON.stringify([attrs.device_orientation, attrs.matrix_modules]),
      this.config?.show_font_fit === true,
    ].join("|");
    if (this._fontItemsKey === key && this._fontItemsMaps === data.maps && this._fontItemsDrawn === drawn)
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
        // Whether the text fits, under the tile: only when the card is set
        // to show it (show_font_fit; no helper line on the card otherwise).
        ...(this.config?.show_font_fit === true && {
          meta: frame.fits
            ? `Fits: ${frame.width} of ${width} columns`
            : attrs.scroll_enabled === false
              ? `Too wide: ${frame.width} columns`
              : `Scrolls: ${frame.width} columns`,
        }),
      };
    });
    this._fontItemsKey = key;
    this._fontItemsMaps = data.maps;
    this._fontItemsDrawn = drawn;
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
   * The font selector's gallery, without a title (the shared
   * section layouts give it theirs), or null when it is off.
   */
  _fontSelectorContent() {
    if (!this._fontSelectorShown()) return null;
    return html`<div class="font-section">
      <yc-collection-gallery
        class="font-gallery"
        .config=${this._listConfig()}
        .memory=${this._galleryMemory("fonts")}
        .items=${this._fontItems()}
        .active=${this._currentFont()}
        searchLabel="Search fonts"
        actionLabel="Use this font"
        emptyLabel="Waiting for the Font Characters sensor."
        .onSelect=${(font) => this._selectFont(font)}
      ></yc-collection-gallery>
    </div>`;
  }

  /**
   * A font picked: shown at once and sent to every lamp of the card; quick
   * successive picks only send the latest one.
   */
  async _selectFont(font) {
    const result = await sendPick(
      this._pendingFont,
      font,
      () => this.callServiceOnTargetEntities("set_font", { font }, { coalesce: "font" }),
      { shown: () => this.requestUpdate(), render: () => this._renderCard(), label: "font" },
    );
    // The mode previews are drawn in the lamp's font: new ones at once.
    if (result === PICK_SENT) this._loadPreviews().catch(() => {});
  }
};
