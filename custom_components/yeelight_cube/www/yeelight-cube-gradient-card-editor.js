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
  PANEL_CHOICE_KEYS,
  SELECTOR_SECTION_DEFAULTS,
  SELECTOR_SECTION_KEYS,
  activeLabels,
  resolveModeSelectorStyle,
} from "./yeelight-cube-gradient-card.js";
import { PREVIEW_SELECTOR_STYLES } from "./selector-shared-styles.js";
import { renderSectionLayoutSettings } from "./section-layout-settings.js";
import { renderActionButtonSettings, renderChoiceGroupSettings } from "./action-button-ui.js";
import { TEXT_CONTROL_KEYS, hideIdleTextControls } from "./text-settings.js";
import { TEXT_BUTTON_KEYS } from "./text-input.js";
import { renderActiveLabelSettings } from "./active-label.js";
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

// The text controls in rows, or all three in one row (icons only).
const TEXT_CONTROL_LAYOUTS = [
  { value: "rows", label: "Rows", title: "One row per control" },
  { value: "compact", label: "Compact", title: "The three side by side, icons only" },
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

  _renderVisibleModeList(extra = nothing) {
    return this._galleryItemsSettings({
      noun: "mode",
      title: "Color Modes",
      extra,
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
  _renderVisibleFontList(extra = nothing) {
    return this._galleryItemsSettings({
      noun: "font",
      extra,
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

  // "Apply to" (the text or the whole panel), under the color modes: only
  // they use it.
  _panelChoiceSettings() {
    const cfg = this._config || {};
    return html`
      ${this._toggle('Show "Apply to" (Text or Whole Panel)', "show_panel_toggle", cfg.show_panel_toggle !== false)}
      ${cfg.show_panel_toggle !== false
        ? renderChoiceGroupSettings(cfg, (key, value) => this._setOption(key, value), PANEL_CHOICE_KEYS)
        : nothing}
    `;
  }

  // Under each font's preview, whether the text fits the lamp (previews
  // only: the text buttons have none).
  _fontFitSettings() {
    const cfg = this._config || {};
    if (!PREVIEW_SELECTOR_STYLES.includes(resolveModeSelectorStyle(cfg))) return nothing;
    return this._toggle("Show Fit on Previews", "show_font_fit", cfg.show_font_fit === true);
  }

  static appearanceProfile = "gradient";

  render() {
    const cfg = this._config || {};
    const set = (key, value) => this._setOption(key, value);
    const labels = activeLabels(cfg);
    const showModes = cfg.show_mode_selector !== false;
    const showFonts = cfg.show_font_selector !== false;
    return html`
      <div class="editor-root">
        ${this._section("global", "Global Settings", html`
          ${this._cardFrameSettings({
            placeholder: "Text",
            lamps: "multiple",
          })}
          <!-- The active label: in Global Settings on every card. -->
          ${this._toggle("Show Active Color Mode", "show_active_mode_label", labels.mode)}
          ${this._toggle("Show Active Font", "show_active_font_label", labels.font)}
          ${labels.mode || labels.font ? renderActiveLabelSettings(cfg, set) : nothing}
        `)}
        ${this._section(
          "preview_appearance",
          "Preview Appearance",
          this._renderAppearance("shared"),
        )}
        ${this._section("text", "Text Input", html`
          ${this._toggle("Show Text Input", "show_text_input", cfg.show_text_input !== false)}
          ${cfg.show_text_input !== false
            ? html`
                ${this._toggle("Apply to Lamp Automatically", "text_auto_apply", cfg.text_auto_apply === true)}
                <div class="hint">Type the text and press Enter${cfg.text_auto_apply === true ? ", or stop typing a moment" : " or Show"}: the lamp shows it, also when it was showing its clock, an effect or a drawing.</div>
                ${cfg.text_auto_apply === true
                  ? nothing
                  : renderSettingsBox("Show Button", renderActionButtonSettings(cfg, set, TEXT_BUTTON_KEYS))}
              `
            : nothing}
        `)}
        ${this._section("text_controls", "Text Controls", html`
          ${this._toggle("Show Alignment", "show_alignment", cfg.show_alignment !== false)}
          ${this._toggle("Show Scrolling", "show_scroll_style", cfg.show_scroll_style !== false)}
          ${this._toggle("Show Scroll Speed", "show_scroll_speed", cfg.show_scroll_speed !== false)}
          ${[cfg.show_alignment, cfg.show_scroll_style, cfg.show_scroll_speed].some((shown) => shown !== false)
            ? html`
                ${this._toggle("Hide Controls That Don't Apply Now", "text_controls_hide_idle", hideIdleTextControls(cfg))}
                <div class="hint">The alignment applies to a text that fits the lamp; the scrolling and its speed to a text wider than the lamp. Off: dimmed instead.</div>
                ${this._choice("Layout", "text_controls_layout", TEXT_CONTROL_LAYOUTS, "rows")}
                ${renderSettingsBox("Controls Style",
                  renderChoiceGroupSettings(cfg, set, {
                    ...TEXT_CONTROL_KEYS,
                    // Compact: icons only.
                    ...(cfg.text_controls_layout === "compact" ? { contentKey: undefined } : {}),
                  }))}
              `
            : nothing}
        `)}
        ${this._section("colors", "Colors", html`
          ${this._toggle("Show Colors", "show_text_colors", cfg.show_text_colors !== false)}
          ${cfg.show_text_colors !== false
            ? html`
                ${this._toggle("Show Background Color", "show_background_color", cfg.show_background_color !== false)}
                <div class="hint">The text's colors (what the color modes blend) and the color around the text.</div>
              `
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
                ${this._toggle("Show Color Modes", "show_mode_selector", showModes)}
                ${this._toggle("Show Fonts", "show_font_selector", showFonts)}
                <!-- Top to bottom as on the card: how the two are grouped,
                     then the lists inside (one look for both), then each
                     list's own settings. -->
                ${showModes && showFonts
                  ? renderSettingsBox(
                      "Grouping",
                      renderSectionLayoutSettings({
                        config: cfg,
                        set,
                        keys: SELECTOR_SECTION_KEYS,
                        defaults: SELECTOR_SECTION_DEFAULTS,
                        styled: ["grouped", "compact"],
                      }),
                    )
                  : nothing}
                ${showModes || showFonts
                  ? renderSettingsBox(
                      showModes && showFonts ? "Lists (Color Modes and Fonts)" : "List",
                      renderStyleSelectorSettings(cfg, set, {
                        allowChips: true,
                        noun: "Item",
                        // A few items each: no search, their own order.
                        tools: false,
                        memory: (this._galleryMemory ||= {}),
                        defaultSize: 55,
                        renderAppearance: () => this._renderAppearance("gallery"),
                      }),
                    )
                  : nothing}
                ${showModes ? this._renderVisibleModeList(this._panelChoiceSettings()) : nothing}
                ${showFonts ? this._renderVisibleFontList(this._fontFitSettings()) : nothing}
              `
            : nothing}
        `)}
        ${this._section("angle", "Angle Selector", html`
          ${this._toggle(
            "Show Angle Selector",
            "show_angle_section",
            cfg.show_angle_section !== false,
          )}
          ${cfg.show_angle_section !== false
            ? html`${createToggleRow(
                  "Only with the Angle Color Modes",
                  "angle_visibility",
                  cfg.angle_visibility !== "always",
                  (event) => this._setOption("angle_visibility", event.target.checked ? "angle_modes" : "always"),
                )}
                <div class="hint">Angle Gradient and Letter Angle Gradient: the other color modes do not use the angle.</div>`
            : nothing}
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
