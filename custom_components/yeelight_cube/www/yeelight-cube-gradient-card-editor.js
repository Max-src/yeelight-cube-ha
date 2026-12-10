import "./preview-appearance-editor.js";
import { LitElement, html, nothing } from "./lib/lit-all.js";
import {
  createButtonGroup,
  createButtonGroupChangeHandler,
  buttonGroupStyles,
} from "./button-group-utils.js";
import {
  sharedEditorStyles,
  YeelightEditorMixin,
  renderSettingsBox,
} from "./editor_ui_utils.js";
import { normalizeCardOptions } from "./card-config.js";
import { renderStyleSelectorSettings } from "./style-selector-ui.js";
import {
  createToggleRow,
  createSliderRow,
  createButtonGroupRow,
} from "./form-row-utils.js";
import {
  orderableListStyles,
} from "./orderable-list-utils.js";
import {
  GRADIENT_MODES,
  SELECTOR_SECTION_DEFAULTS,
  SELECTOR_SECTION_KEYS,
} from "./yeelight-cube-gradient-card.js";
import { renderSectionLayoutSettings } from "./section-layout-settings.js";
import { actionButtonContentChoices } from "./action-button-utils.js";
import {
  VISIBILITY_KEYS,
  visibleItems,
  withAllItems,
  withVisibleItems,
} from "./visible-items.js";
import { defineOnce } from "./card-registration.js";
import {
  FONT_NAMES,
  fontLabel,
} from "./font-frame.js";

const ALIGNMENTS = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];
const PANEL_TOGGLE_STYLES = [
  { value: "minimal", label: "Minimal" },
  { value: "switch", label: "Switch" },
  { value: "card", label: "Card" },
  { value: "tabs", label: "Tabs" },
  { value: "chip", label: "Chip" },
];
// When the scroll style buttons show.
const SCROLL_VISIBILITY = [
  { value: "always", label: "Always", title: "Always (dimmed while the text fits the lamp)" },
  { value: "scrolling", label: "When it scrolls", title: "Only while the text is wider than the lamp" },
];
const SHAPES = [
  { value: "square", label: "Square" },
  { value: "rounded", label: "Rounded" },
  { value: "round", label: "Round" },
];
const ANGLE_VALUE_DISPLAYS = [
  { value: "none", label: "None" },
  { value: "text", label: "Text" },
  { value: "input", label: "Input" },
];
const ANGLE_STYLES = [
  { value: "rectangle", label: "Rectangle", title: "Gradient Bar (Rectangle or Square)" },
  { value: "wheel", label: "Wheel", title: "Gradient wheel with optional arrow mask" },
  { value: "compass", label: "Compass", title: "Circular dial with configurable overlay shape" },
  { value: "matrix_preview", label: "Matrix", title: "Mini Matrix — pixel grid preview of gradient" },
  { value: "capsule", label: "Capsule", title: "Horizontal pill slider for angle" },
];
const RECTANGLE_SHAPES = [
  { value: "rectangle", label: "Rectangle", title: "Wide gradient bar (4:1)" },
  { value: "square", label: "Square", title: "Square shape (1:1)" },
];
const COMPASS_SHAPES = [
  { value: "none", label: "None", title: "No overlay shape, just selector dot" },
  { value: "needle", label: "Needle", title: "Tapered diamond needle" },
  { value: "beam", label: "Beam", title: "Spotlight wedge beam" },
  { value: "arrow", label: "Arrow", title: "Arrow shape overlay" },
  { value: "star", label: "Star", title: "Five-pointed star overlay" },
  { value: "rectangle", label: "Rectangle", title: "Turning rectangle overlay" },
];
const COMPASS_LABELS = [
  { value: "none", label: "None", title: "No coordinate labels" },
  { value: "under", label: "Under", title: "Coordinates behind shape/colors" },
  { value: "over", label: "Over", title: "Coordinates always visible over shape" },
];
const CAPSULE_THEMES = [
  { value: "flat", label: "Flat", title: "No background, blends with card" },
  { value: "subtle", label: "Subtle", title: "Light tinted background" },
  { value: "filled", label: "Filled", title: "Deeper background, strong contrast" },
];
const VALUE_SIDES = [
  { value: "left", label: "Left" },
  { value: "under", label: "Under" },
  { value: "right", label: "Right" },
];

class YeelightCubeGradientCardEditor extends YeelightEditorMixin(LitElement) {
  static get properties() {
    return {
      _config: { type: Object },
      _open: { state: true },
    };
  }

  constructor() {
    super();
    this._config = {};
  }

  // Older configs arrive in today's names (normalizeCardOptions); unset
  // options keep their defaults: only what the user changes is saved.
  setConfig(config) {
    this._config = { ...normalizeCardOptions(config, "gradient") };
    this.requestUpdate();
  }

  // The modes the card shows, in order (as the card: visible-items.js).
  _visibleModeList() {
    return visibleItems(
      GRADIENT_MODES,
      (mode) => mode,
      this._config,
      VISIBILITY_KEYS.gradientModes,
    );
  }

  _renderVisibleModeList() {
    return this._galleryItemsSettings({
      noun: "mode",
      title: "Color Modes",
      items: this._visibleModeList(),
      all: [...GRADIENT_MODES],
      labelFor: (mode) => mode,
      onList: (modes) =>
        withVisibleItems(
          this._config,
          VISIBILITY_KEYS.gradientModes,
          GRADIENT_MODES,
          modes,
        ),
      onReset: () => withAllItems(this._config, VISIBILITY_KEYS.gradientModes),
    });
  }

  // The fonts the card shows, in order (as the card: visible-items.js).
  _renderVisibleFontList() {
    return this._galleryItemsSettings({
      noun: "font",
      items: visibleItems(FONT_NAMES, (font) => font, this._config, VISIBILITY_KEYS.fonts),
      all: [...FONT_NAMES],
      labelFor: fontLabel,
      onList: (fonts) =>
        withVisibleItems(this._config, VISIBILITY_KEYS.fonts, FONT_NAMES, fonts),
      onReset: () => withAllItems(this._config, VISIBILITY_KEYS.fonts),
    });
  }

  _fireConfigChanged() {
    super._fireConfigChanged({
      // The Text card (a card saved as the former Gradient card moves over).
      type: "custom:yeelight-cube-text-card",
      ...this._config,
    });
  }

  // The angle control's style (older formats arrive in today's names).
  _angleStyle() {
    return this._config.rotary_unified_style || "compass";
  }

  static get styles() {
    return [
      sharedEditorStyles,
      buttonGroupStyles,
      orderableListStyles,
    ];
  }

  // The rows of this editor, on the shared editor rows.
  _toggle(label, key, checked) {
    return createToggleRow(label, key, checked, (event) =>
      this._onSwitchChange(event, key),
    );
  }

  _choice(label, key, options, fallback) {
    return createButtonGroupRow(
      label,
      createButtonGroup(
        options,
        this._config[key] || fallback,
        createButtonGroupChangeHandler(key, (value) =>
          this._setOption(key, value),
        ),
      ),
    );
  }

  _range(label, key, fallback, range, unit) {
    return createSliderRow(
      label,
      this._config[key] ?? fallback,
      range,
      (event) => this._setOption(key, Number(event.target.value)),
      unit,
    );
  }

  static appearanceProfile = "gradient";

  render() {
    const cfg = this._config || {};
    const panelStyle = cfg.panel_toggle_style || "minimal";
    return html`
      <div class="editor-root">
        ${this._section("global", "Global Settings", html`
          ${this._cardFrameSettings({
            placeholder: "Text",
            lamps: "multiple",
          })}
        `)}
        ${this._section(
          "preview_appearance",
          "Preview Appearance",
          this._renderAppearance("shared"),
        )}
        ${this._section("text", "Text", html`
          ${this._toggle("Show Text Box", "show_text_input", cfg.show_text_input !== false)}
          <div class="hint">Type the text and press Enter or Show: the lamp shows it, also when it was showing its clock, an effect or a drawing.</div>
          ${this._toggle("Show Scroll Style", "show_scroll_style", cfg.show_scroll_style !== false)}
          ${cfg.show_scroll_style !== false
            ? renderSettingsBox("Scroll Style", html`
                ${this._choice("Show", "scroll_style_visibility", SCROLL_VISIBILITY, "always")}
                ${this._choice("Buttons", "scroll_style_content", actionButtonContentChoices, "icon_text")}
                ${this._choice("Shape", "scroll_style_shape", SHAPES, "rounded")}
              `)
            : nothing}
        `)}
        ${this._section("label", "Active Mode and Font Label", html`
          ${this._toggle(
            "Show Active Mode and Font Label",
            "show_active_mode_label",
            cfg.show_active_mode_label === true,
          )}
          ${cfg.show_active_mode_label === true
            ? this._choice("Alignment", "active_mode_label_align", ALIGNMENTS, "left")
            : nothing}
        `)}
        ${this._section("mode", "Color Mode and Font Selector", html`
          ${this._toggle(
            "Show Color Mode and Font Selector",
            "show_selectors",
            cfg.show_selectors !== false,
          )}
          ${cfg.show_selectors !== false
            ? html`
                ${this._toggle("Show Color Modes", "show_mode_selector", cfg.show_mode_selector !== false)}
                ${this._toggle("Show Fonts", "show_font_selector", cfg.show_font_selector !== false)}
                <div class="hint">The color modes and the fonts share one layout and its settings (size, pagination...), grouped in tabs or any other section layout below.</div>
                ${cfg.show_mode_selector !== false ? this._renderVisibleModeList() : nothing}
                ${cfg.show_font_selector !== false ? this._renderVisibleFontList() : nothing}
                <!-- The shared gallery settings (the same as the Clock and
                     Native Effects editors), for both. -->
                ${renderStyleSelectorSettings(cfg, (key, value) => this._setOption(key, value), {
                  allowChips: true,
                  noun: "Item",
                  memory: (this._galleryMemory ||= {}),
                  defaultSize: 50,
                  renderAppearance: () => this._renderAppearance("gallery"),
                })}
                ${cfg.show_mode_selector !== false && cfg.show_font_selector !== false
                  ? renderSettingsBox(
                      "Grouping Layout",
                      renderSectionLayoutSettings({
                        config: cfg,
                        set: (key, value) => this._setOption(key, value),
                        keys: SELECTOR_SECTION_KEYS,
                        defaults: SELECTOR_SECTION_DEFAULTS,
                        styled: ["grouped", "compact"],
                      }),
                    )
                  : nothing}
              `
            : nothing}
        `)}
        ${this._section("panel", "Apply to Whole Panel", html`
          ${this._toggle(
            'Show "Apply to Whole Panel"',
            "show_panel_toggle",
            cfg.show_panel_toggle !== false,
          )}
          ${cfg.show_panel_toggle !== false
            ? html`
                ${this._choice("Panel Toggle Style", "panel_toggle_style", PANEL_TOGGLE_STYLES, "minimal")}
                ${this._choice("Toggle Shape", "panel_toggle_shape", SHAPES, "round")}
                ${panelStyle !== "card" && panelStyle !== "tabs"
                  ? this._choice("Alignment", "panel_toggle_align", ALIGNMENTS, "left")
                  : nothing}
              `
            : nothing}
        `)}
        ${this._section("angle", "Angle Selector", html`
          ${this._toggle(
            "Show Angle Selector",
            "show_angle_section",
            cfg.show_angle_section !== false,
          )}
          ${this._choice("Show Angle Value", "angle_value_display", ANGLE_VALUE_DISPLAYS, "none")}
          ${createButtonGroupRow(
            "Angle Selector Style",
            createButtonGroup(
              ANGLE_STYLES,
              this._angleStyle(),
              createButtonGroupChangeHandler("rotary_unified_style", (value) =>
                this._setOption("rotary_unified_style", value),
              ),
            ),
          )}
          ${this._angleStyleSettings(this._angleStyle())}
        `)}
      </div>
    `;
  }

  // The settings of the chosen angle style.
  _angleStyleSettings(style) {
    const cfg = this._config;
    const size = () =>
      this._range("Element Size", "rotary_size", 80, { min: 30, max: 100, step: 5 }, "%");
    const dot = () =>
      this._toggle("Show Selector Dot", "show_selector_dot", cfg.show_selector_dot !== false);
    const snap = () =>
      this._toggle(
        "Snap to Coordinates",
        "compass_snap_to_coordinates",
        cfg.compass_snap_to_coordinates === true,
      );
    switch (style) {
      case "rectangle":
        return renderSettingsBox("Rectangle Settings", html`
          ${size()} ${dot()}
          ${this._choice("Shape", "rectangle_shape", RECTANGLE_SHAPES, "rectangle")}
          ${snap()}
        `);
      case "wheel":
        return renderSettingsBox("Wheel Settings", html`
          ${size()} ${dot()}
          ${this._toggle("Show Arrow Mask", "wheel_show_mask", cfg.wheel_show_mask === true)}
          ${snap()}
        `);
      case "compass":
        return renderSettingsBox("Compass Settings", html`
          ${size()} ${dot()}
          ${this._choice("Overlay Shape", "compass_shape", COMPASS_SHAPES, "none")}
          ${this._choice("Coordinates", "compass_labels_mode", COMPASS_LABELS, "under")}
          ${snap()}
        `);
      case "matrix_preview":
        return renderSettingsBox("Matrix Preview Settings", html`
          ${size()} ${this._renderAppearance("rotary")}
          ${this._toggle(
            "Show Text Preview",
            "matrix_rotary_text_preview",
            cfg.matrix_rotary_text_preview === true,
          )}
        `);
      case "capsule":
        return renderSettingsBox("Capsule Settings", html`
          ${this._choice("Theme", "capsule_theme", CAPSULE_THEMES, "subtle")}
          ${this._range("Thickness", "capsule_thickness", 6, { min: 2, max: 10, step: 1 }, "px")}
          ${snap()}
          ${(cfg.angle_value_display || "none") !== "none"
            ? this._choice("Angle Value Side", "capsule_angle_value_side", VALUE_SIDES, "right")
            : nothing}
        `);
      default:
        return nothing;
    }
  }
}

defineOnce("yeelight-cube-gradient-card-editor", YeelightCubeGradientCardEditor);
