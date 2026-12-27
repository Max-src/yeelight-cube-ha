import { LitElement, html } from "./lib/lit-all.js";
import "./preview-appearance-editor.js";
import { normalizePreviewAppearance } from "./preview-appearance.js";
import {
  VISIBILITY_KEYS,
  withAllItems,
  withVisibleItems,
} from "./visible-items.js";
import {
  sharedEditorStyles,
  YeelightEditorMixin,
  renderSettingsBox,
} from "./editor_ui_utils.js";
import { createToggleRow, createSliderRow } from "./form-row-utils.js";
import { createButtonGroup, buttonGroupStyles } from "./button-group-utils.js";
import { orderableListStyles } from "./orderable-list-utils.js";
import { renderActionButtonSettings } from "./action-button-ui.js";
import { independentActionConfig } from "./action-button-utils.js";
import { normalizeCardOptions } from "./card-config.js";
import "./clock-preset-manager.js";
import { getTargetEntities } from "./service-call-utils.js";
import {
  nativeEffectCatalog,
  stopWaitingForCatalog,
  withNativeEffectCatalog,
} from "./native-effect-catalog.js";
import {
  sharedRotationInterval,
  saveEditorRotationInterval,
} from "./shared-lamp-settings.js";
import {
  nativeEffectItems,
  isEffectName,
  nativeEffectPreviewConfig,
  nativeEffectFrame,
  STILL_PREVIEW_SECONDS,
} from "./native-effect-card-utils.js";
import { renderLightSliderSettings } from "./slider-settings-ui.js";
import { renderStyleSelectorSettings } from "./style-selector-ui.js";
import {
  renderModeControlSettings,
  renderColorModeSettings,
  renderVisibleColorModes,
} from "./mode-controls-settings.js";
import { defineOnce } from "./card-registration.js";
import { NATIVE_COLOR_MODES } from "./clock-preview-utils.js";
import { clockPresetLibrary } from "./clock-preset-utils.js";
import { lampInputs } from "./card-base.js";

class YeelightCubeNativeEffectsCardEditor extends YeelightEditorMixin(LitElement) {
  static properties = {
    _config: { state: true },
    _open: { state: true },
  };
  // The first section, Global Settings, opens with the editor.
  static openSection = "general";
  setConfig(config) {
    this._config = normalizePreviewAppearance(
      independentActionConfig(normalizeCardOptions(config, "native")),
      "native",
    );
  }
  _change(key, value) {
    this._setOption(key, value);
  }

  // What the editor shows from hass (editor_ui_utils set hass): the lamp
  // picker, its first lamp (the effect catalogue and the effect the color
  // previews draw; not its matrix_colors, lampInputs), the shared color
  // presets (and the services saving them) and the lamp's shared rotation
  // interval. The preset manager gets the new hass when one of them changes.
  _hassInputs(hass) {
    const config = this._config || {};
    return [
      ...super._hassInputs(hass),
      ...lampInputs(hass.states[getTargetEntities(config)[0]]),
      clockPresetLibrary(hass),
      hass.services,
      sharedRotationInterval(hass, config, "native"),
    ];
  }
  _toggle(label, key, fallback = true) {
    return createToggleRow(label, key, this._config[key] ?? fallback, (event) =>
      this._change(key, event.target.checked),
    );
  }
  static appearanceProfile = "native";
  _choices(label, key, choices, fallback) {
    return html`<div class="form-row">
      <label>${label}</label>${createButtonGroup(
        choices,
        this._config[key] || fallback,
        (event) => this._change(key, event.currentTarget.dataset.value),
      )}
    </div>`;
  }


  // Removed from the page: not kept waiting for the lamp's catalogue.
  disconnectedCallback() {
    super.disconnectedCallback();
    stopWaitingForCatalog(this);
  }

  render() {
    if (!this._config) return "";
    const config = this._config;
    const targets = getTargetEntities(config);
    // The lamp's catalogue (native-effect-catalog.js: the editor renders
    // again when it arrives).
    const attrs =
      withNativeEffectCatalog(
        this._hass?.states[targets[0]]?.attributes,
        nativeEffectCatalog(this._hass, targets[0], this),
      ) || {};
    const effects = nativeEffectItems(attrs, {
      ...config,
      visible_effects: undefined,
      hidden_effects: undefined,
    });
    const names = effects.map((item) => item.name);
    const visible = Array.isArray(config.visible_effects)
      ? [...new Set(config.visible_effects)].filter(isEffectName)
      : names;
    const change = (key, value) => this._change(key, value);
    return html`<div class="editor-root">
      ${this._section(
        "general",
        "Global Settings",
        html`
          ${this._cardFrameSettings({
            placeholder: "Native Effects",
            lamps: "multiple",
            previews: true,
          })}
        `,
      )}
      ${this._section(
        "preview_appearance",
        "Preview Appearance",
        this._renderAppearance("shared"),
      )}
      ${this._section(
        "preview",
        "Lamp Preview",
        html`
          ${this._toggle("Show Lamp Preview", "show_preview")}
          ${config.show_preview !== false
            ? renderSettingsBox(
                "Preview Settings",
                html`
                  ${createSliderRow(
                    "Size",
                    config.lamp_preview_size ?? 100,
                    { min: 30, max: 100, step: 5 },
                    (event) =>
                      change("lamp_preview_size", Number(event.target.value)),
                    "%",
                  )}
                  ${this._renderAppearance("lamp")}
                `,
              )
            : ""}
        `,
      )}
      ${this._section(
        "actions",
        "Actions",
        renderModeControlSettings("actions", config, change),
      )}
      ${this._section(
        "sliders",
        "Sliders",
        html`
          ${this._toggle("Show Brightness Slider", "show_brightness")}
          ${this._toggle("Show Speed Slider", "show_animation_speed")}
          ${this._toggle("Show Intensity Slider", "show_intensity")}
          ${config.show_brightness !== false ||
          config.show_animation_speed !== false ||
          config.show_intensity !== false
            ? renderLightSliderSettings(config, change)
            : ""}
        `,
      )}
      ${this._section(
        "orientation",
        "Device Orientation",
        html`${this._toggle("Show Effect Direction", "show_effect_direction")}
        ${renderModeControlSettings("orientation", config, change)}`,
      )}
      ${this._section(
        "colors",
        "Color Modes & Controls",
        html`${this._toggle("Show Color Modes", "show_color_modes")}
        ${config.show_color_modes !== false
          ? renderSettingsBox(
              "Color Mode Style",
              html`${renderColorModeSettings(config, change)}
              ${this._toggle(
                "Show 'Save Color Mode' Button",
                "show_save_color_mode_button",
              )}
              ${renderVisibleColorModes(this, NATIVE_COLOR_MODES)}`,
            )
          : ""}
        ${config.show_color_modes !== false
          ? renderSettingsBox(
              "Control buttons",
              renderActionButtonSettings(config, change),
            )
          : ""}`,
      )}
      ${this._section(
        "presets",
        "Custom Colors",
        html`<yeelight-clock-preset-manager
          .hass=${this._hass}
          .showLibrary=${true}
          .libraryKinds=${["color_mode"]}
          .libraryKind=${"color_mode"}
          .saveKinds=${["color_mode"]}
          .buttonStyle=${config.buttons_style || "modern"}
          .contentMode=${config.buttons_content_mode || "icon_text"}
          .frameRenderer=${(color) => {
            const effect =
              effects.find((item) => item.name === attrs.native_effect) ||
              effects[0];
            return effect
              ? nativeEffectFrame(
                  effect,
                  {
                    ...attrs,
                    native_effect_color: color,
                    native_effect_color_mode: "normal",
                  },
                  STILL_PREVIEW_SECONDS,
                )
              : [];
          }}
        ></yeelight-clock-preset-manager>`,
      )}
      ${this._section(
        "previews",
        "Previews",
        html`
          ${this._toggle("Show Gallery", "show_gallery")}
          ${config.show_gallery !== false
            ? renderSettingsBox(
                "Browser Settings",
                html`
                  ${this._galleryItemsSettings({
                    noun: "effect",
                    items: visible,
                    all: names,
                    labelFor: (name) =>
                      names.includes(name)
                        ? name
                        : `${name} (currently unavailable)`,
                    onList: (items) =>
                      withVisibleItems(
                        this._config,
                        VISIBILITY_KEYS.effects,
                        names,
                        items,
                      ),
                    onReset: () =>
                      withAllItems(this._config, VISIBILITY_KEYS.effects),
                  })}
                  ${renderStyleSelectorSettings(
                    config,
                    change,
                    {
                      allowOriginal: true,
                      allowChips: true,
                      noun: "Effect",
                      memory: (this._galleryMemory ||= {}),
                      renderAppearance: () => this._renderAppearance("gallery"),
                      toolsStyle: config.show_family_filter !== false || config.show_sort !== false,
                      // On the gallery's top row, beside the search.
                      toolRows: html`
                  ${createToggleRow(
                    "Family Filter",
                    "show_family_filter",
                    config.show_family_filter !== false,
                    (event) => change("show_family_filter", event.target.checked),
                  )}
                  <div class="hint">Shows one family of effects; this browser remembers the choice.</div>
                  ${createToggleRow(
                    "Sort Toggle",
                    "show_sort",
                    config.show_sort !== false,
                    (event) => change("show_sort", event.target.checked),
                  )}
                  <div class="hint">Default, A → Z or By family; this browser remembers the choice.</div>
                      `,
                    },
                  )}
                  <!-- The gallery's previews (not the lamp preview's). -->
                  ${this._toggle(
                    "Gallery Matches Lamp Brightness",
                    "preview_brightness",
                    false,
                  )}
                  ${createToggleRow(
                    "Show Effect Family Icon",
                    "show_family_icons",
                    config.show_family_icons !== false,
                    (event) => change("show_family_icons", event.target.checked),
                  )}
                  <div class="hint">Each effect's family (🔥 Glow, ✨ Sparkles, 🎵 Music...), named when you hover it.</div>
                  ${createToggleRow(
                    "Show Effect Type Icons",
                    "show_badges",
                    config.show_badges !== false,
                    (event) => change("show_badges", event.target.checked),
                  )}
                  <div class="hint">Official or Experimental (🧪), and Directional, named when you hover them.</div>
                `,
              )
            : ""}
        `,
      )}
      ${this._section(
        "favourites",
        "Favourites",
        renderModeControlSettings(
          "favourites",
          nativeEffectPreviewConfig(config),
          change,
          [],
          "effect",
          () =>
            html`${createSliderRow(
              "Size",
              config.effect_preview_size ?? 100,
              { min: 30, max: 100, step: 5 },
              (event) =>
                change("effect_preview_size", Number(event.target.value)),
              "%",
            )}${this._renderAppearance("favourites")}`,
        ),
      )}
      ${this._section(
        "rotation",
        "Effect Rotation",
        renderModeControlSettings(
          "rotation",
          config,
          change,
          effects.map((item) => ({ key: item.name, title: item.name })),
          "effect",
          null,
          {
            interval: sharedRotationInterval(this._hass, config, "native"),
            onIntervalChange: (seconds) =>
              saveEditorRotationInterval(this._hass, config, "native", seconds),
          },
        ),
      )}
    </div>`;
  }
  static styles = [
    sharedEditorStyles,
    buttonGroupStyles,
    orderableListStyles,
  ];
}
defineOnce("yeelight-cube-native-effects-card-editor", YeelightCubeNativeEffectsCardEditor);
