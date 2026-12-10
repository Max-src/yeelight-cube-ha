import { LitElement, html, nothing, unsafeCSS } from "./lib/lit-all.js";

import { resolvePreviewAppearance } from "./preview-appearance.js";
import { VISIBILITY_KEYS, visibleItems } from "./visible-items.js";

import { SUPERSEDED } from "./card-command-controller.js";

import { AngleCommandController } from "./angle-wheel-utils.js";
import { notifyUnreported } from "./notify-utils.js";

import {
  TEXT_SELECTOR_STYLES,
  PREVIEW_SELECTOR_STYLES,
} from "./selector-shared-styles.js";

import { defineOnce, registerCustomCard } from "./card-registration.js";
import { createSliderDraft } from "./slider-control-utils.js";
import { createPendingValue } from "./pending-value.js";
import { tabBar } from "./tab-bar.js";
import { galleryCardSize, valueKey, YeelightCardMixin, cubeLampEntities } from "./card-base.js";
import {
  cardNotice,
  cardShell,
  lampNotFoundNotice,
  lampUnavailableLine,
  NOTICE,
} from "./card-shell.js";
import { previewOnly } from "./offline-preview-state.js";
import { normalizeCardOptions, itemLabel } from "./card-config.js";
import { AngleControlMixin } from "./gradient-angle-control.js";
import { ModeSelectorMixin } from "./gradient-mode-selector.js";
import { GRADIENT_CARD_CSS } from "./gradient-card-styles.js";
import { FontSelectorMixin, selectorsShown } from "./font-selector.js";
import { TextInputMixin } from "./text-input.js";
import { TextScrollMixin } from "./text-scroll.js";
import { sectionLayoutFromConfig } from "./section-layouts.js";
import { isDarkTheme } from "./color-utils.js";

// Host methods the angle capsule markup may call (see bindHostEvents).
const CAPSULE_HANDLERS = new Set([
  "_startCapsuleDrag",
  "_endCapsuleDrag",
  "_handleCapsuleAngleInput",
  "_handleCapsuleWheel",
]);

// The modes shown and their order: the shared visible-items rule
// (visible-items.js), set in the editor's ordered list.
// The old localStorage + eye-overlay edit mode has been removed.

/** All gradient mode names, in display/iteration order. Exported so the
 * editor's visible-modes drag-drop list offers the same canonical set. */
export const GRADIENT_MODES = [
  "Solid Color",
  "Letter Gradient",
  "Column Gradient",
  "Row Gradient",
  "Angle Gradient",
  "Radial Gradient",
  "Letter Angle Gradient",
  "Letter Vertical Gradient",
  // The colors in a random order over the text (or the whole panel).
  "Random Colors",
  // The colors one pixel after another over the panel, repeated: the text
  // shows the pattern (the whole panel: all of it).
  "Repeating Colors",
];

// ── Unified mode selector ──────────────────────────────────────────────────
// Historically the card had TWO ways to pick a gradient mode: a text-style
// selector (buttons/pills/dropdown/…) AND a clickable preview gallery.  They
// served the exact same purpose, so they are now ONE selector with a single
// `style_selector_style` config key covering every presentation:
//   Text styles:    "filled" | "dropdown" | "chips"
//   Preview styles: "preview-list" | "preview-grid" | "preview-mosaic" |
//                   "preview-strip" | "preview-carousel" | "preview-wheel" |
//                   "preview-album"
// Preview styles render live mini-matrix previews of every mode (click to
// apply); text styles are lightweight and skip ALL preview backend calls.
// Two appearance axes apply across EVERY style (shared design language with
// the other cards): `selector_shape` (square/rounded/round) and the size
// slider (`gallery_preview_size`, scales previews AND text buttons).
// TEXT_SELECTOR_STYLES / PREVIEW_SELECTOR_STYLES / resolveSelectorShape are
// shared with the clock card via ./selector-shared-styles.js.
/**
 * The mode selector's layout: a known style, else the preview list (older
 * layouts are migrated by normalizeCardOptions).
 */
function resolveModeSelectorStyle(cfg) {
  const style = cfg?.style_selector_style;
  return TEXT_SELECTOR_STYLES.includes(style) ||
    PREVIEW_SELECTOR_STYLES.includes(style)
    ? style
    : "preview-list";
}

// The color mode and font selectors, always grouped in a shared section
// layout (tabs by default): the option names the editor stores
// (renderSectionLayoutSettings) and the card reads (sectionLayoutFromConfig).
export const SELECTOR_SECTION_KEYS = Object.freeze({
  layout: "selectors_layout",
  style: "selectors_style",
  border: "selectors_border",
  width: "selectors_width",
  zoom: "selectors_zoom",
  radius: "selectors_radius",
  buttonShape: "selectors_button_shape",
  wrap: "selectors_wrap",
  overlay: "selectors_overlay",
  tabIcons: "selectors_tab_icons",
  headers: "selectors_headers",
});
export const SELECTOR_SECTION_DEFAULTS = Object.freeze({
  layout: "tabs",
  border: "none",
  tabIcons: true,
  headers: true,
});

// The "Apply to Whole Panel" tabs: the text's pixels or the whole panel.
const PANEL_TABS = [
  {
    key: "pixels",
    label: "Pixels",
    icon: html`<svg width="12" height="9" viewBox="0 0 12 9" fill="currentColor" style="flex-shrink:0;opacity:0.75"><rect x="0" y="0" width="3" height="3" rx="0.5"/><rect x="4.5" y="0" width="3" height="3" rx="0.5"/><rect x="9" y="0" width="3" height="3" rx="0.5"/><rect x="0" y="5" width="3" height="3" rx="0.5"/><rect x="4.5" y="5" width="3" height="3" rx="0.5"/><rect x="9" y="5" width="3" height="3" rx="0.5"/></svg>`,
  },
  {
    key: "panel",
    label: "Panel",
    icon: html`<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" style="flex-shrink:0;opacity:0.85"><rect x="0" y="0" width="5" height="5" rx="1"/><rect x="7" y="0" width="5" height="5" rx="1"/><rect x="0" y="7" width="5" height="5" rx="1"/><rect x="7" y="7" width="5" height="5" rx="1"/></svg>`,
  },
];

// The render gate's holds while the angle is set: the pointer held on its
// slider or capsule, the slider or capsule in use, the rotary dragged, a
// value typed (gradient-angle-control.js).
const ANGLE_HOLDS = ["angle-pointer", "angle-slider", "angle-drag", "angle-typing"];

class YeelightCubeGradientCard extends TextScrollMixin(TextInputMixin(FontSelectorMixin(
  ModeSelectorMixin(AngleControlMixin(YeelightCardMixin(LitElement))),
))) {
  static editor = [
    "yeelight-cube-gradient-card-editor",
    "./yeelight-cube-gradient-card-editor.js",
  ];
  // The angle capsule names its handlers in data-on-* attributes.
  static hostEvents = (name) => CAPSULE_HANDLERS.has(name);

  // No reactive properties: _renderCard() requests a Lit update when what
  // the card shows changed (see set hass) through the card's render gate:
  // held while an angle is dragged, slid or typed (ANGLE_HOLDS), the render
  // is made when that ends.
  static styles = unsafeCSS(GRADIENT_CARD_CSS);

  constructor() {
    super();
    // Every service call of this card (except the debounced angle, see
    // _angleCommands) goes through the card's queue (this._commands).
    // The angle the user is setting, kept until the lamp reports it back so
    // re-renders during/after a drag never snap the controls to the old angle.
    this._angleDraft = createSliderDraft({
      tolerance: 1,
      isDragging: () => this._angleBusy(),
      onExpire: () => this._renderCard(),
    });
    // --- UI/interaction state ---
    this._pendingAngle = null;
    this._angleCommands = new AngleCommandController(
      (angle) => {
        this._lastAngleSent = angle;
        this._onAngleApplied();
      },
      // A failed service call was shown by Home Assistant already.
      (error) =>
        notifyUnreported(this, error, error?.message || "The angle could not be updated."),
    );
    this._lastAngleSent = null;
    // A picked mode and the full-panel switch show until the lamp confirms
    // them (or for 5 s), so an older update never takes them back; a new
    // value from the lamp (another dashboard) wins.
    const rerender = () => this.isConnected && this._renderCard();
    this._pendingMode = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingPanel = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingFont = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingText = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._pendingScrollStyle = createPendingValue({ onExpire: rerender, yieldToLamp: true });
    this._previewEventListenerRegistered = false; // Track event listener for global preview cache
  }

  /** Gradient mode names in display order (the visible-modes config). */
  _orderedModes() {
    return visibleItems(
      GRADIENT_MODES,
      (mode) => mode,
      this.config,
      VISIBILITY_KEYS.gradientModes,
    );
  }

  // One call for all target lamps (the backend runs them in parallel), through
  // the card's command queue: sent in order, results from a previous
  // configuration dropped. Rejects on failure (HA has already shown it).
  // options.coalesce: see CardCommandController.execute.
  connectedCallback() {
    super.connectedCallback();
    // Re-establish the preview event subscription dropped on disconnect.
    if (!this._previewEventListenerRegistered && this._hass) {
      this._setupPreviewEventListener();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._angleRelease) {
      for (const type of ["mouseup", "pointerup", "touchend", "touchcancel"])
        document.removeEventListener(type, this._angleRelease, true);
      this._angleRelease = null;
    }
    this._angleCommands.reset();
    this._previewContext = (this._previewContext || 0) + 1;
    // Unsubscribe from preview events
    if (this._unsubscribePreviewEvents) {
      this._unsubscribePreviewEvents();
      this._unsubscribePreviewEvents = null;
    }
    this._previewEventListenerRegistered = false;

    // Clear pending timers
    if (this._previewReloadTimer) {
      clearTimeout(this._previewReloadTimer);
      this._previewReloadTimer = null;
    }
    this._pendingMode.clear();
    this._pendingPanel.clear();
    this._pendingFont.clear();
    this._pendingText.clear();
    this._pendingScrollStyle.clear();
    if (this._anglePreviewReloadTimer) {
      clearTimeout(this._anglePreviewReloadTimer);
      this._anglePreviewReloadTimer = null;
    }
    if (this._previewRetryTimer) {
      clearTimeout(this._previewRetryTimer);
      this._previewRetryTimer = null;
    }
    // Detach any document-level rotary drag listeners left from an
    // in-progress drag, and end every hold.
    this._removeRotaryDocListeners();
    this._gate.clear();
  }

  setConfig(config) {
    config = resolvePreviewAppearance(normalizeCardOptions(config, "gradient"), "gradient");
    this._angleCommands.reset();
    this._commands?.reset();
    this._pendingAngle = null;
    this._removeRotaryDocListeners();
    this._gate.release("angle-drag");
    clearTimeout(this._anglePreviewReloadTimer);
    clearTimeout(this._previewRetryTimer);
    clearTimeout(this._previewReloadTimer);
    this._unsubscribePreviewEvents?.();
    this._unsubscribePreviewEvents = null;
    this._previewEventListenerRegistered = false;
    this._previewContext = (this._previewContext || 0) + 1;
    // One resolved layout for the card, its gallery and its editor (older
    // configs used other keys, see resolveModeSelectorStyle).
    config = { ...config, style_selector_style: resolveModeSelectorStyle(config) };

    this.config = config;
    this._setupPreviewEventListener();
    this._renderCard();
  }

  static getStubConfig(hass) {
    const allEntities = cubeLampEntities(hass);
    const firstEntity = allEntities[0] || "";
    return {
      type: "custom:yeelight-cube-text-card",
      entity: firstEntity,
      target_entities: allEntities.length > 0 ? allEntities : [],
      style_selector_style: "preview-wheel",
      selector_shape: "rounded",
      show_mode_selector: true,
      show_panel_toggle: true,
      show_font_selector: true,
      show_text_input: true,
      show_scroll_style: true,
      show_active_mode_label: false,
      rotary_unified_style: "rectangle",
      show_angle_section: true,
      angle_value_display: "none",
      show_angle_slider: false,
      panel_toggle_style: "minimal",
      rotary_size: "100",
      gallery_background_color: "transparent",
      wheel_nav_position: "sides",
      preview_show_titles: false,
      gallery_pixel_style: "circle",
      gallery_ignore_black_pixels: true,
      preview_size: 64,
      gallery_spacing_mode: "normal",
      rectangle_shape: "rectangle",
      show_selector_dot: true,
      compass_snap_to_coordinates: false,
      wheel_height: "195",
      gallery_matrix_box_shadow: false,
      show_card_background: true,
    };
  }

  _hassReceived(hass, previous) {
    // A new connection, or another lamp shown (the first one configured
    // came back, or went): the previews are the new one's.
    const lampChanged =
      this._previewEventListenerRegistered &&
      this._previewEventsEntity !== this._primaryEntity(hass);
    if (previous?.connection !== hass?.connection || lampChanged) {
      this._unsubscribePreviewEvents?.();
      this._unsubscribePreviewEvents = null;
      this._previewEventListenerRegistered = false;
      this._previewContext = (this._previewContext || 0) + 1;
    }
    if (lampChanged && hass && this.isConnected) {
      this._ensurePreviews();
      return;
    }

    // Re-establish preview event subscription if lost (connectedCallback may
    // fire before hass is available, so this is a belt-and-suspenders guard).
    if (!this._previewEventListenerRegistered && hass) {
      this._setupPreviewEventListener();
    }
  }

  // Nothing the card shows changed (_hassInputs) and no pending value waits
  // for the lamp's echo: nothing to do (card-base set hass).
  _hassPending() {
    return (
      this._pendingMode.value != null ||
      this._pendingPanel.value != null ||
      this._pendingFont.value != null ||
      this._pendingText.value != null ||
      this._pendingScrollStyle.value != null
    );
  }

  _hassUpdated(hass) {
    if (!this.config) return;
    const entity = hass?.states?.[this._primaryEntity()];
    if (!entity) {
      // No lamp (or it was removed): render() shows the notice.
      this._renderCard();
      return;
    }
    const attrs = entity.attributes;

    // Pending values: dropped once the lamp reports them.
    this._pendingPanel.settle(attrs.full_panel || false);
    this._pendingMode.settle(attrs.mode);
    this._pendingFont.settle(attrs.font);
    this._pendingText.settle(attrs.custom_text);
    this._pendingScrollStyle.settle(attrs.scroll_style);

    // The gallery's previews follow what they are drawn from (the text, its
    // angle, colors, font, alignment and scroll (and its style), the background, the
    // columns shown, the panel mode; for the font tiles, the mode): reloaded after 500 ms without a
    // change. Not the lamp's frame itself: it changes at every step of a
    // scrolling text or a stream, and kept the reload waiting. Text
    // selectors need no previews.
    if (this._isPreviewSelectorActive()) {
      const previewKey = [
        attrs.custom_text,
        attrs.angle,
        valueKey(attrs.text_colors),
        attrs.font,
        attrs.alignment,
        attrs.scroll_enabled,
        attrs.scroll_style,
        valueKey(attrs.background_color),
        attrs.matrix_columns,
        attrs.full_panel || false,
        attrs.mode,
      ].join("\u0000");
      if (previewKey !== this._previewKey) {
        this._previewKey = previewKey;
        clearTimeout(this._previewReloadTimer);
        this._previewReloadTimer = setTimeout(() => {
          this._loadPreviews().catch((err) =>
            console.error("[Gradient Card] Error reloading previews:", err),
          );
        }, 500);
      }
    }

    // The gallery follows the lamp's mode at once (another dashboard, an
    // automation, the confirmed echo of a pick), even while a render waits.
    if (attrs.mode !== this._lastMode) {
      this._lastMode = attrs.mode;
      this._refreshGallery();
    }

    // A picked mode shows until the lamp confirms it (_pendingMode), so
    // an older update never takes it back.
    this._renderCard();
  }

  // What the card shows from the lamp, compared value by value with the last
  // update: its state and the attributes the controls, gallery and matrix
  // preview read (color lists by content).
  _hassInputs(hass) {
    const entity = hass?.states?.[this._primaryEntity()];
    const attrs = entity?.attributes || {};
    return [
      this.config,
      entity?.state,
      previewOnly({ config: this.config, _hass: hass }),
      attrs.angle,
      attrs.mode,
      attrs.full_panel,
      attrs.custom_text,
      valueKey(attrs.text_colors),
      // The lamp's 100 colors change at every step of a scrolling text: read
      // only by the angle matrix's text preview (the preview gallery draws
      // the backend's previews, reloaded by _hassUpdated).
      attrs.font,
      attrs.alignment,
      valueKey(attrs.background_color),
      attrs.matrix_columns,
      // The font selector: what the lamp shows, its tiles' text and look.
      attrs.content_mode,
      attrs.matrix_mode,
      attrs.scroll_enabled,
      attrs.scroll_style,
      attrs.device_orientation,
      this._fontData()?.maps,
      this.config?.matrix_rotary_text_preview === true
        ? valueKey(attrs.matrix_colors)
        : undefined,
    ];
  }

  /** An angle is being dragged, slid or typed: the drag path moves the
   * visuals. */
  _angleBusy() {
    return ANGLE_HOLDS.some((name) => this._gate.held(name));
  }

  /** Show the current state: a Lit update, or, while the gate is held, one
   * when the interaction ends. */
  _renderCard() {
    this._gate.request();
  }

  render() {
    const hass = this._hass;
    if (!hass || !this.config) return nothing;
    const primaryEntity = this._primaryEntity();
    const stateObj = primaryEntity ? hass.states[primaryEntity] : null;
    if (!stateObj)
      return primaryEntity
        ? lampNotFoundNotice(this, primaryEntity)
        : cardNotice(this, NOTICE.noLamp);

    const currentAngle = this._displayAngle(stateObj);

    // The mode selector: the shared gallery (text or preview styles), with
    // the fonts (show_selectors hides both).
    const showModeSelector =
      selectorsShown(this.config) && this.config.show_mode_selector !== false;
    const showPanelToggle = this.config.show_panel_toggle !== false;
    const showAngleSection = this.config.show_angle_section !== false;
    const showAngleSlider = this.config.show_angle_slider !== false;

    // Get current lamp state for runtime controls
    const colorMode = this._getCurrentMode() || "Solid Color";
    // The switched value until the lamp confirms it, else the lamp's.
    const applyToWholePanel =
      this._pendingPanel.value ?? (stateObj.attributes.full_panel || false);

    // Get panel toggle style + shape + alignment from config
    const panelToggleStyle = this.config.panel_toggle_style || "minimal";
    const panelToggleShape = this.config.panel_toggle_shape || "round";
    const labelAlign = this.config.active_mode_label_align || "left";
    const panelToggleAlign = this.config.panel_toggle_align || "left";
    const _alignToJustify = (a) =>
      a === "center" ? "center" : a === "right" ? "flex-end" : "flex-start";

    // Check if rotary should be in header
    const rotaryInHeader = this.config.rotary_in_header === true;
    const showActiveModeLabel = this.config.show_active_mode_label === true;

    const cardContent = html`
      <div class="yc-stack">
        ${previewOnly(this) ? lampUnavailableLine() : nothing}
        ${this._textInputTemplate()}
        ${this._scrollStyleTemplate()}
        ${
          rotaryInHeader && showAngleSection
            ? html`
          <div class="card-header gc-header-rotary-row">
            <div class="header-rotary"
              @mousedown=${this._onAngleAreaMouseDown}
              @touchstart=${this._onAngleAreaTouchStart}
              @focusin=${this._onAngleAreaFocusIn}
              @focusout=${this._onAngleAreaFocusOut}
              @input=${this._onAngleAreaInput}
              @keydown=${this._onAngleAreaKeyDown}
              @change=${this._onAngleAreaChange}
              @mouseout=${this._onAngleAreaMouseOut}
            ><yc-angle-view
              .draw=${(angle = currentAngle) => this._angleRotaryTemplate(angle, true)}
            ></yc-angle-view></div>
          </div>
        `
            : nothing
        }
        ${
          showModeSelector || showPanelToggle || this._fontSelectorShown()
            ? html`
        <!-- Runtime Controls: the active mode (and font) label -->
        <div class="runtime-controls" ?hidden=${!showActiveModeLabel}>
          <div class="control-section yc-stack yc-controls">
            ${
              showActiveModeLabel
                ? html`<div class="gc-active-mode-row" style="justify-content:${_alignToJustify(labelAlign)}">
                     <div class="gc-active-mode-label" id="gc-active-mode-label" title="Currently active mode">
                       <span class="gc-aml-dot"></span>
                       <span class="gc-aml-text">${itemLabel(this.config, colorMode, colorMode)}</span>
                     </div>
                     ${this._activeFontLabel()}
                   </div>`
                : nothing
            }
          </div>
        </div>
        `
            : nothing
        }
        ${this._selectorsTemplate(
          showModeSelector ? this._galleryTemplate() : null,
          showPanelToggle
            ? html`<div class="panel-section-wrapper yc-row" style=${panelToggleStyle !== "card" && panelToggleStyle !== "tabs" ? `justify-content:${_alignToJustify(panelToggleAlign)};` : ""}>
                ${this._renderPanelToggle(applyToWholePanel, panelToggleStyle, panelToggleShape)}
              </div>`
            : null,
        )}
        ${
          showAngleSection
            ? html`
        <div class="angle-section">
          <div class="angle-row"
            @mousedown=${this._onAngleAreaMouseDown}
            @touchstart=${this._onAngleAreaTouchStart}
            @focusin=${this._onAngleAreaFocusIn}
            @focusout=${this._onAngleAreaFocusOut}
            @input=${this._onAngleAreaInput}
            @keydown=${this._onAngleAreaKeyDown}
            @change=${this._onAngleAreaChange}
            @mouseout=${this._onAngleAreaMouseOut}
          >
            ${
              showAngleSlider && this._getRotaryStyleInfo().style !== "capsule"
                ? html`
              <input id="angleslider" class="angle-slider" type="range" min="0" max="359" step="1" value=${Math.round(currentAngle)}
                @mousedown=${this._onAngleSliderPress}
                @touchstart=${this._onAngleSliderPress}
                @input=${this._onAngleSliderInput}
                @mouseup=${this._onAngleSliderRelease}
                @touchend=${this._onAngleSliderRelease}
                @touchcancel=${this._onAngleSliderRelease}
                @mouseleave=${this._onAngleSliderLeave} />
            `
                : nothing
            }
            ${
              !rotaryInHeader
                ? html`<yc-angle-view
                    .draw=${(angle = currentAngle) => this._angleRotaryTemplate(angle)}
                  ></yc-angle-view>`
                : nothing
            }
          </div>
        </div>
        `
            : nothing
        }
      </div>
    `;

    return cardShell(this, html`<div class="card-content">${cardContent}</div>`);
  }

  updated(changedProperties) {
    super.updated(changedProperties);
    const stateObj = this._hass?.states?.[this._primaryEntity()];
    if (!stateObj) {
      this._previewsConfig = null;
      return;
    }
    // Preview styles need the backend previews (shared cache): on a new
    // configuration, or a lamp that is back.
    if (this._previewsConfig !== this.config) {
      this._previewsConfig = this.config;
      this._ensurePreviews();
    }
    // An input the user changed keeps its value over its attribute: show
    // the current angle in them after each render (the drag path sets them
    // itself).
    if (this._angleBusy()) return;
    const angle = this._displayAngle(stateObj);
    this._syncAngleValueDisplay(angle);
    const slider = this.shadowRoot?.getElementById("angleslider");
    if (slider) slider.value = Math.round(angle);
  }

  // ── Declarative event handlers (bound in the Lit templates) ─────────────

  /** Whether the colors go to the whole panel: the pick, else the lamp's. */
  _applyToPanel() {
    return (
      this._pendingPanel.value ??
      (this._hass?.states?.[this._primaryEntity()]?.attributes?.full_panel || false)
    );
  }

  /**
   * "Apply to Whole Panel" set (every toggle style): shown at once, until
   * the lamp confirms it (or for 5 s). Reads and keeps the card's state, not
   * the DOM: grouped with the fonts, the toggle is drawn in the shared
   * section layout's own shadow root.
   */
  _setApplyToPanel(applyToPanel) {
    if (!this._hass || !this._primaryEntity()) return;
    if (this._panelBusy || applyToPanel === this._applyToPanel()) return;
    this._pendingPanel.set(applyToPanel);
    this._panelBusy = true;
    this._renderCard();
    this.callServiceOnTargetEntities("set_full_panel", { full_panel: applyToPanel })
      .then(() => {
        // Gallery thumbnails need the preview cache: reload it.
        this._loadPreviews().catch(() => {});
      })
      .catch(() => {
        // On error, show the lamp's value again
        this._pendingPanel.clear();
      })
      .finally(() => {
        this._panelBusy = false;
        this._renderCard();
      });
  }

  _togglePanel(e) {
    e?.preventDefault();
    e?.stopPropagation();
    this._setApplyToPanel(!this._applyToPanel());
  }

  // The handlers are arrow functions: grouped, the toggle is rendered by the
  // shared section layout, which would otherwise be their `this`.
  _renderPanelToggle(applyToWholePanel, style, shape = "round") {
    const toggle = (e) => this._togglePanel(e);
    const busy = this._panelBusy === true;
    switch (style) {
      case "switch":
        return html`
          <div class="panel-toggle switch" data-shape=${shape}>
            <label @click=${toggle}>Apply to Whole Panel</label>
            <div class="switch-container" @click=${toggle}>
              <input type="checkbox" class="apply-to-panel" .checked=${applyToWholePanel} ?disabled=${busy} tabindex="-1">
              <span class="switch-slider"></span>
            </div>
          </div>
        `;

      case "card":
        return html`
          <div class="panel-toggle card ${
            applyToWholePanel ? "active" : ""
          }" data-shape=${shape} data-toggle-card="true" @click=${toggle}>
            <label>Apply to Whole Panel</label>
            <div class="card-indicator"></div>
            <input type="checkbox" class="apply-to-panel" .checked=${applyToWholePanel} ?disabled=${busy} tabindex="-1">
          </div>
        `;

      case "tabs":
        return html`
          <div class="panel-toggle-tabs">
            ${tabBar({
              tabs: PANEL_TABS,
              active: applyToWholePanel ? "panel" : "pixels",
              shape,
              label: "Apply to",
              onSelect: (key) => this._setApplyToPanel(key === "panel"),
            })}
          </div>
        `;

      case "chip":
        return html`
          <div class="panel-toggle chip${applyToWholePanel ? " active" : ""}" data-shape=${shape} data-chip-toggle="true" @click=${toggle}>
            <span class="chip-dot"></span>
            <span class="chip-text">Whole Panel</span>
          </div>
        `;

      case "minimal":
      default:
        return html`
          <div class="panel-toggle minimal${applyToWholePanel ? " active" : ""}" data-shape=${shape} data-minimal-toggle="true" @click=${toggle}>
            <span class="minimal-indicator"></span>
            <span class="minimal-text">Whole Panel</span>
          </div>
        `;
    }
  }

  /**
   * Return the primary entity ID (first target entity, or fallback single entity).
   */
  /**
   * Return the resolved unified mode-selector style (see resolveModeSelectorStyle).
   */
  _getModeSelectorStyle() {
    return resolveModeSelectorStyle(this.config);
  }

  /**
   * The color mode selector (`modes`: its gallery, or null when hidden),
   * with the panel toggle (`panel`, or null), and the font selector: one
   * selector, both galleries with the same settings (layout, size,
   * pagination...), grouped in a shared section layout (tabs, dropdown,
   * carousel...). Either one alone needs no group; the panel toggle goes
   * with the color modes, or alone without them.
   */
  _selectorsTemplate(modes, panel) {
    const fonts = this._fontSelectorContent();
    if (!modes || !fonts)
      return html`${modes ?? nothing}${panel ?? nothing}${fonts ? this._fontSelectorTemplate(fonts) : nothing}`;
    const modesContent = html`${modes}${panel ?? nothing}`;
    const { layout, options } = sectionLayoutFromConfig(
      this.config,
      SELECTOR_SECTION_KEYS,
      SELECTOR_SECTION_DEFAULTS,
      {
        dark: isDarkTheme(this, this._hass),
        // Preview Hover renders the selectors in its own shadow root.
        contentStyles: this.constructor.styles,
        label: "Text style",
      },
    );
    // A box of its own (<yc-sections> lays itself out as its contents), so
    // the card's stack spaces it as any section.
    return html`<div class="gc-selectors-box"><yc-sections
      class="gc-selectors"
      layout=${layout}
      .sections=${[
        { key: "modes", title: "Color mode", icon: "🌈", content: () => modesContent },
        { key: "fonts", title: "Font", icon: "🔤", content: () => fonts },
      ]}
      .options=${options}
    ></yc-sections></div>`;
  }

  /**
   * True when the mode selector or the font selector is shown with
   * previews (the backend draws both, preview_gradient_modes). All preview
   * machinery (backend preview service, event subscription, wheel
   * controller, persistent preview element) is active only then.
   */
  _isPreviewSelectorActive() {
    const modes =
      selectorsShown(this.config) &&
      this.config?.show_mode_selector !== false &&
      PREVIEW_SELECTOR_STYLES.includes(this._getModeSelectorStyle());
    return modes || this._fontTilesShown();
  }

  /**
   * Return the current gradient mode, preferring the pending (picked) mode.
   * Falls back to the entity's reported mode, or null.
   */
  _getCurrentMode() {
    if (this._pendingMode.value) return this._pendingMode.value;
    const primaryEntity = this._primaryEntity();
    const entityState = primaryEntity && this._hass?.states[primaryEntity];
    return entityState?.attributes?.mode || null;
  }

  /**
   * A mode picked in the gallery: shown at once and sent. The gallery stays
   * live while it is sent (like the Palette card's): quick successive picks
   * only send the latest one, and an older pick finishing never takes the
   * newer one back.
   */
  async _selectMode(mode) {
    // Shown at once; its timeout starts once it is sent.
    this._pendingMode.hold(mode);
    this.requestUpdate();

    // The panel setting shown (also when its toggle is hidden), so picking
    // a mode never silently turns panel mode off.
    const applyToPanel = this._applyToPanel();

    try {
      const result = await this.callServiceOnTargetEntities(
        "set_mode",
        { mode, full_panel: applyToPanel },
        // Quick successive picks only send the latest one.
        { coalesce: "select" },
      );
      // Never sent: the newer pick owns the highlight and the wheel.
      if (result === SUPERSEDED) return;
      // Keep the pick until the backend echoes the new mode back through
      // entity state (settled in `set hass`). The service resolves before
      // the hardware command completes (fire-and-forget backend), so
      // clearing after a blind delay made the highlight snap back to the OLD
      // mode until the echo arrived — a visible blink on every selection.
      // Safety timeout: dropped if no echo arrives (e.g. lamp offline) so
      // the UI resyncs with reality.
      // A newer pick (still being sent) keeps its own.
      if (this._pendingMode.value === mode) this._pendingMode.set(mode);
      this._renderCard();
      // The font tiles are drawn in the lamp's mode: new ones at once (the
      // lamp has it when the action returns).
      if (this._fontTilesShown()) this._loadPreviews().catch(() => {});
    } catch (error) {
      console.error("Error changing mode:", error);
      if (this._pendingMode.value === mode) this._pendingMode.clear();
      this._renderCard();
    }
  }

  // Angle-related methods (from angle gradient card)
  // Angle control events are bound declaratively on the Lit-rendered
  // .angle-row / .header-rotary containers (see _onAngleArea* handlers and
  // _startRotaryDocDrag for the document-level drag listeners).

  // Always get the current textColors from the entity state
  _getCurrentTextColors() {
    const entityId = this._primaryEntity();
    const hass = this._hass;
    if (hass && entityId && hass.states[entityId]) {
      const stateObj = hass.states[entityId];
      return stateObj.attributes.text_colors || [[255, 255, 255]];
    }
    return [[255, 255, 255]];
  }

  getCardSize() {
    return galleryCardSize(resolveModeSelectorStyle(this.config));
  }
}

// The Text card (formerly the Gradient card): its earlier type stays, so
// dashboards made with it keep working (its editor saves the new one).
defineOnce("yeelight-cube-text-card", YeelightCubeGradientCard);
defineOnce("yeelight-cube-gradient-card", class extends YeelightCubeGradientCard {});

if (typeof window !== "undefined") {
  registerCustomCard({
      type: "yeelight-cube-text-card",
      name: "Yeelight Text Card",
      description:
        "Type the lamp's text and pick its font, color mode and gradient angle, with live previews",
      preview: true,
    });
}
