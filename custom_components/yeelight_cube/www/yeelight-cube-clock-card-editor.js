import { renderActiveLabelSettings } from "./active-label.js";
import { renderStyleSelectorSettings } from "./style-selector-ui.js";
import { normalizeClockAppearance } from "./preview-appearance.js";
import {
  renderClockSharedAppearance,
  renderClockSectionAppearance,
  clockAppearanceEditorStyles,
} from "./preview-appearance-editor.js";
import {
  renderModeControlSettings,
  renderColorModeSettings,
  renderVisibleColorModes,
} from "./mode-controls-settings.js";
import { LitElement, html } from "./lib/lit-all.js";
import "./clock-preset-manager.js";
import { renderActionButtonSettings, renderChoiceGroupSettings } from "./action-button-ui.js";
import { clockContentKeys } from "./clock-card-controls.js";
import { independentActionConfig } from "./action-button-utils.js";
import {
  clockPresetLibrary,
  clockPresetKey,
  clockStylesWithPresets,
  visibleClockStyles,
  clockStyleVisibilityConfig,
} from "./clock-preset-utils.js";
import { VISIBILITY_KEYS, withAllItems } from "./visible-items.js";

import {
  sharedEditorStyles,
  YeelightEditorMixin,
  renderSettingsBox,
} from "./editor_ui_utils.js";
import { buttonGroupStyles } from "./button-group-utils.js";
import { createToggleRow } from "./form-row-utils.js";
import { getClockStyles, NATIVE_COLOR_MODES } from "./clock-preview-utils.js";
import { normalizeCardOptions } from "./card-config.js";
import { renderLightSliderSettings } from "./slider-settings-ui.js";
import { orderableListStyles } from "./orderable-list-utils.js";
import { defineOnce } from "./card-registration.js";
import {
  sharedRotationInterval,
  saveEditorRotationInterval,
} from "./shared-lamp-settings.js";

class YeelightCubeClockCardEditor extends YeelightEditorMixin(LitElement) {
  static get properties() {
    return {
      _open: { state: true },
    };
  }

  // Foldable sections follow the card's top→bottom element order; the
  // first, Global Settings, opens with the editor.
  static openSection = "general";

  constructor() {
    super();
    this._config = {};
    this._hass = null;
  }

  static get styles() {
    return [
      sharedEditorStyles,
      buttonGroupStyles,
      orderableListStyles,
      clockAppearanceEditorStyles,
    ];
  }

  setConfig(config) {
    // The card's option names (card-config: the older speed_* slider ones).
    const cfg = independentActionConfig(normalizeCardOptions(config, "clock"), {
      buttons_style: "modern",
      buttons_content_mode: "icon_text",
    });
    this._config = normalizeClockAppearance(cfg);
    this.requestUpdate();
  }

  // What the editor shows from hass (editor_ui_utils set hass): the lamp
  // picker, the shared clock presets (and the services saving them) and the
  // lamps' shared rotation interval.
  _hassInputs(hass) {
    return [
      ...super._hassInputs(hass),
      clockPresetLibrary(hass),
      hass.services,
      sharedRotationInterval(hass, this._config || {}, "clock"),
    ];
  }

  shouldUpdate() {
    return !!this._hass;
  }

  render() {
    if (!this._hass || !this._hass.states) {
      return html`<div
        style="padding: 20px; color: var(--secondary-text-color, #666);"
      >
        Loading…
      </div>`;
    }
    const config = normalizeClockAppearance({
      buttons_style: "modern",
      buttons_content_mode: "icon_text",
      ...this._config,
    });
    // Several changes from one control (e.g. the interval rows and their
    // total) build on each other.
    let next = config;
    const change = (key, value) => {
      next = { ...next, [key]: value };
      this._commitConfig(next);
    };
    const modes = clockStylesWithPresets(
      getClockStyles(),
      clockPresetLibrary(this._hass),
    ).map((style) => ({ key: clockPresetKey(style), title: style.name }));

    // Editor sections follow the card's visual order.
    return html`
      <div class="editor-root">
        ${this._section(
          "general",
          "Global Settings",
          html`
            ${this._cardFrameSettings({
              placeholder: "Clock",
              lamps: "multiple",
              previews: true,
            })}
            <!-- The active label: in Global Settings on every card. -->
            ${createToggleRow(
              "Show Active Style",
              "show_active_label",
              config.show_active_label !== false,
              (e) => this._onSwitchChange(e, "show_active_label"),
            )}
            ${config.show_active_label !== false ? renderActiveLabelSettings(config, change) : ""}
          `,
        )}
        ${this._section(
          "preview_appearance",
          "Preview Appearance",
          renderClockSharedAppearance(config, change, this),
        )}
        ${this._section(
          "lamp_preview",
          "Lamp Preview",
          html`
            ${createToggleRow(
              "Show Lamp Preview",
              "show_current_preview",
              config.show_current_preview !== false,
              (e) => this._onSwitchChange(e, "show_current_preview"),
            )}
            ${config.show_current_preview !== false
              ? renderSettingsBox(
                  "Preview Settings",
                  renderClockSectionAppearance(config, change, "lamp", this),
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
          "speed",
          "Sliders",
          html`
            ${createToggleRow(
              "Show Brightness Slider",
              "show_brightness",
              config.show_brightness !== false,
              (e) => this._onSwitchChange(e, "show_brightness"),
            )}
            ${createToggleRow(
              "Show Speed Slider",
              "show_animation_speed",
              config.show_animation_speed !== false,
              (e) => this._onSwitchChange(e, "show_animation_speed"),
            )}
            ${createToggleRow(
              "Show Intensity Slider",
              "show_intensity",
              config.show_intensity !== false,
              (e) => this._onSwitchChange(e, "show_intensity"),
            )}
            ${renderLightSliderSettings(config, (key, value) =>
              this._setOption(key, value))}
          `,
        )}
        ${this._section(
          "orientation",
          "Device Orientation",
          html`${renderModeControlSettings("orientation", config, change)}
            <div class="hint">Shown only when the lamp turns its clock's digits for the mount.</div>`,
        )}
        ${this._section(
          "display",
          "Content & Controls",
          html`
            ${createToggleRow(
              "Show Content Toggle",
              "show_content_toggle",
              config.show_content_toggle !== false,
              (e) => this._onSwitchChange(e, "show_content_toggle"),
            )}
            ${config.show_content_toggle !== false
              ? renderSettingsBox(
                  "Content Toggle Style",
                  renderChoiceGroupSettings(config, change, clockContentKeys(config)),
                )
              : ""}
            ${createToggleRow(
              "Show Format Toggles",
              "show_format_toggles",
              config.show_format_toggles !== false,
              (e) => this._onSwitchChange(e, "show_format_toggles"),
            )}
            ${createToggleRow(
              "Show Color Modes",
              "show_color_modes",
              config.show_color_modes !== false,
              (e) => this._onSwitchChange(e, "show_color_modes"),
            )}
            ${config.show_color_modes !== false
              ? renderSettingsBox(
                  "Color mode style",
                  html`
                    ${renderColorModeSettings(config, change)}
                    ${createToggleRow(
                      "Show 'Save Color Mode' Button",
                      "show_save_color_mode_button",
                      config.show_save_color_mode_button !== false,
                      (e) => this._onSwitchChange(e, "show_save_color_mode_button"),
                    )}
                    ${createToggleRow(
                      "Show 'Save Clock Style' Button",
                      "show_save_clock_style_button",
                      config.show_save_clock_style_button !== false,
                      (e) => this._onSwitchChange(e, "show_save_clock_style_button"),
                    )}
                    ${renderVisibleColorModes(this, NATIVE_COLOR_MODES)}
                  `,
                )
              : ""}
            ${renderSettingsBox(
              "Control buttons",
              renderActionButtonSettings(config, (key, value) =>
              this._setOption(key, value)),
            )}
          `,
        )}
        ${this._section(
          "presets",
          "Custom Clock Styles and Colors",
          html`
            <yeelight-clock-preset-manager
              .hass=${this._hass}
              .showLibrary=${true}
              .buttonStyle=${config.buttons_style || "modern"}
              .contentMode=${config.buttons_content_mode || "icon_text"}
            ></yeelight-clock-preset-manager>
          `,
        )}
        ${this._section(
          "previews",
          "Previews",
          html`
            ${createToggleRow(
              "Show Gallery",
              "show_gallery",
              config.show_gallery !== false,
              (event) => this._onSwitchChange(event, "show_gallery"),
            )}
            ${config.show_gallery !== false
              ? renderSettingsBox(
                  "Browser Settings",
                  html`
                    ${this._renderVisibleStyleList()}
                    ${renderStyleSelectorSettings(config, change, {
                      allowOriginal: true,
                      allowChips: true,
                      manage: "custom styles",
                      memory: (this._galleryMemory ||= {}),
                      toolsStyle: config.show_family_filter !== false || config.show_sort !== false,
                      // On the gallery's top row, beside the search.
                      toolRows: html`
                    ${createToggleRow(
                      "Family Filter",
                      "show_family_filter",
                      config.show_family_filter !== false,
                      (event) => change("show_family_filter", event.target.checked),
                    )}
                    <div class="hint">Shows one family of styles; this browser remembers the choice.</div>
                    ${createToggleRow(
                      "Sort Toggle",
                      "show_sort",
                      config.show_sort !== false,
                      (event) => change("show_sort", event.target.checked),
                    )}
                    <div class="hint">Default, A → Z or By family; this browser remembers the choice.</div>
                      `,
                      renderAppearance: () =>
                        renderClockSectionAppearance(
                          config,
                          change,
                          "gallery",
                          this,
                          { size: false },
                        ),
                    })}
                    ${createToggleRow(
                      "Show Style Family Icon",
                      "show_family_icons",
                      config.show_family_icons !== false,
                      (event) => change("show_family_icons", event.target.checked),
                    )}
                    <div class="hint">The family of the effect behind the digits (🔥 Glow, ✨ Sparkles, 🎵 Music...), named when you hover it.</div>
                    ${createToggleRow(
                      "Show Style Type Icons",
                      "show_badges",
                      config.show_badges !== false,
                      (event) => change("show_badges", event.target.checked),
                    )}
                    <div class="hint">Official, Experimental (🧪) or Custom (✏️), named when you hover them.</div>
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
            config,
            change,
            modes,
            "clock mode",
            () =>
              renderClockSectionAppearance(config, change, "favourites", this),
          ),
        )}
        ${this._section(
          "rotation",
          "Clock Mode Rotation",
          renderModeControlSettings(
            "rotation",
            config,
            change,
            modes,
            "clock mode",
            null,
            {
              interval: sharedRotationInterval(this._hass, config, "clock"),
              onIntervalChange: (seconds) =>
                saveEditorRotationInterval(this._hass, config, "clock", seconds),
            },
          ),
        )}
      </div>
    `;
  }

  // Ordered list of styles shown in the selector (all styles when unset).
  _visibleStyleList() {
    const all = clockStylesWithPresets(
      getClockStyles(),
      clockPresetLibrary(this._hass),
    );
    return visibleClockStyles(all, this._config).map(clockPresetKey);
  }

  _renderVisibleStyleList() {
    const allStyles = clockStylesWithPresets(
      getClockStyles(),
      clockPresetLibrary(this._hass),
    );
    const labels = new Map(
      allStyles.map((style) => [
        clockPresetKey(style),
        style.name + (style.presetId ? " (Custom)" : ""),
      ]),
    );
    return this._galleryItemsSettings({
      noun: "style",
      items: this._visibleStyleList(),
      all: allStyles.map(clockPresetKey),
      labelFor: (key) => labels.get(key) || key,
      onList: (keys) =>
        clockStyleVisibilityConfig(this._config, allStyles, keys),
      onReset: () => withAllItems(this._config, VISIBILITY_KEYS.clockStyles),
    });
  }




}

defineOnce("yeelight-cube-clock-card-editor", YeelightCubeClockCardEditor);
