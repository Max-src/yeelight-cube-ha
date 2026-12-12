// The Draw card's color sections (recent / lamp palette / lamp colors /
// drawing colors) in the shared section layouts (<yc-sections>,
// section-layouts.js). Mixed into YeelightCubeDrawCard.
import { html } from "./lib/lit-all.js";
import "./yc-swatches.js";
import { sectionLayoutFromConfig } from "./section-layouts.js";
import { isDarkTheme } from "./color-utils.js";
import { COLOR_SECTION_DEFAULTS, COLOR_SECTION_KEYS } from "./draw_card_const.js";

export const PaletteCardsMixin = (Base) => class extends Base {
  _renderPaletteCards(
    cfg,
    showRecentColors,
    showLampPalette,
    showLampColors,
    showImagePalette,
  ) {
    // Every section's colors: the shared swatches, picking the draw color.
    const layout = cfg.swatch_layout || "row";
    const swatches = (palette, weights) => html`<yc-swatches
      .colors=${palette}
      .weights=${weights ? palette.map((color) => weights.get(color)) : undefined}
      .active=${this.selectedColor}
      .onSelect=${(color) => this._selectColor(color)}
      selectable
      layout=${layout}
      shape=${cfg.swatch_shape || "round"}
      info=${cfg.color_info_display || "none"}
      order=${layout === "gradient" || layout === "fill" ? "smooth" : "given"}
      ?free-pick=${cfg.swatch_free_pick === true}
      direction=${cfg.swatch_blinds_direction || "rows"}
      expand-style=${cfg.swatch_expand_style || "pill"}
      button-shape=${cfg.colors_button_shape || "rounded"}
      style="--yc-swatch-size:${Number(cfg.colors_size) || 28}px"
    ></yc-swatches>`;
    const sections = [];
    const section = (key, title, icon, palette, weights = null) =>
      sections.push({
        key,
        title,
        icon,
        empty: !palette.length,
        content: swatches(palette, weights),
      });
    if (showRecentColors)
      section("recent", "Recent Colors", "🕘", this.recentColors || []);
    if (showLampPalette)
      section("lamp", "Lamp Palette", "🎨", this.getLampGradientColors() || []);
    if (showLampColors) {
      const { palette, weights } = this._getLampMatrixColors();
      section("lampcolors", "Lamp Colors", "💡", palette, weights);
    }
    if (showImagePalette) {
      const { palette, weights } = this._getCurrentColors();
      section("image", "Drawing Colors", "🖌️", palette, weights);
    }
    if (!sections.length) return html``;

    // The sections' border: always, never, or in a dark theme (auto).
    const { layout: sectionLayout, options } = sectionLayoutFromConfig(
      cfg,
      COLOR_SECTION_KEYS,
      COLOR_SECTION_DEFAULTS,
      { dark: isDarkTheme(this, this.hass), label: "Colors", emptyLabel: "No colors yet." },
    );
    return html`<yc-sections
      layout=${sectionLayout}
      .sections=${sections}
      .options=${options}
    ></yc-sections>`;
  }
};
