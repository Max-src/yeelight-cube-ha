// Stylesheet of the gradient card (adopted once per shadow root by LitElement).
import { activeLabelStyles } from "./active-label.js";
import { cardLayoutStyles } from "./card-layout-utils.js";
import { collectionGalleryStyles } from "./collection-gallery.js";
import { getCapsuleCSS } from "./capsule-slider-utils.js";
import { sectionLayoutStyles } from "./section-layouts.js";

// Card stylesheet (static; adopted once per shadow root by LitElement).
export const GRADIENT_CARD_CSS = `
        ${cardLayoutStyles}
        
        /* Header rotary styling - sized for 88px height */
        .header-rotary {
          flex-shrink: 0;
        }
        
        .header-rotary .wheel-container,
        .header-rotary .rect-container,
        .header-rotary .matrix-preview-container,
        .header-rotary .compass-container {
          margin: 0;
          gap: 4px;
        }
        
        .header-rotary svg {
          max-width: 88px !important;
          max-height: 88px !important;
          width: 88px !important;
          height: 88px !important;
        }
        
        .header-rotary .color-rect {
          /* Remove fixed sizing - let inline styles handle dynamic sizing */
          aspect-ratio: auto !important;
        }
        
        /* Force shapes to fill container in header mode */
        .header-rotary svg circle,
        .header-rotary svg rect,
        .header-rotary svg polygon,
        .header-rotary svg path {
          transform-origin: center;
        }
        
        /* Override percentage-based sizing in header mode */
        .header-rotary .color-wheel,
        .header-rotary #angle-preview {
          width: 88px !important;
          height: 88px !important;
        }
        
        .card-content {
          max-width: 480px;
          margin: 0 auto;
        }
        #color-list { position: relative; }
        .action-row {
          display: flex;
          gap: 16px;
          margin-top: 16px;
          justify-content: stretch;
          width: 100%;
        }
        .add-btn {
          background: color-mix(in srgb, var(--success-color, #43a047) 15%, var(--card-background-color, #fff));
          border: none;
          border-radius: 8px;
          color: var(--success-color, #43a047);
          padding: 10px 0;
          cursor: pointer;
          font-size: 1em;
          font-weight: 500;
          flex: 1 1 0;
          transition: background 0.2s;
          width: 100%;
        }
        .add-btn:hover { background: color-mix(in srgb, var(--success-color, #43a047) 25%, var(--card-background-color, #fff)); }
        .save-btn {
          background: color-mix(in srgb, var(--primary-color) 15%, var(--card-background-color, #fff));
          border: none;
          border-radius: 8px;
          color: var(--primary-color, #0077cc);
          padding: 10px 0;
          cursor: pointer;
          font-size: 1em;
          font-weight: 500;
          flex: 1 1 0;
          transition: background 0.2s;
          width: 100%;
        }
        .save-btn:hover { background: color-mix(in srgb, var(--primary-color) 25%, var(--card-background-color, #fff)); }
        .angle-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .angle-slider {
          flex: 1 1 auto;
          min-width: 120px;
          -webkit-appearance: none;
          appearance: none;
          height: 4px;
          border-radius: 2px;
          background: var(--divider-color, #e0e0e0);
          outline: none;
          cursor: pointer;
          margin: 8px 0;
        }
        .angle-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          height: 20px;
          width: 20px;
          border-radius: 50%;
          background: var(--primary-color, #1976d2);
          cursor: pointer;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
          border: none;
          transition: all 0.2s ease;
        }
        .angle-slider::-moz-range-thumb {
          height: 20px;
          width: 20px;
          border-radius: 50%;
          background: var(--primary-color, #1976d2);
          cursor: pointer;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
          border: none;
          transition: all 0.2s ease;
        }

        /* Compass center angle display */
        .compass-center-input {
          width: 100%;
          height: 100%;
          border: 1px solid var(--divider-color, rgba(128,128,128,0.3));
          border-radius: 6px;
          background: color-mix(in srgb, var(--card-background-color, #fff) 85%, transparent);
          color: var(--primary-text-color, #333);
          font-size: 12px;
          font-weight: 700;
          text-align: center;
          box-sizing: border-box;
          padding: 0;
          -moz-appearance: textfield;
          outline: none;
        }
        .compass-center-input::-webkit-outer-spin-button,
        .compass-center-input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .compass-center-input[readonly] {
          cursor: default;
        }
        .rotary-overlay-value {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          z-index: 2;
        }
        .rotary-overlay-value input {
          width: 80px;
          height: 34px;
          border: 1px solid var(--divider-color, rgba(128,128,128,0.3));
          border-radius: 8px;
          background: color-mix(in srgb, var(--card-background-color, #fff) 85%, transparent);
          color: var(--primary-text-color, #333);
          font-size: 16px;
          font-weight: 700;
          text-align: center;
          box-sizing: border-box;
          padding: 0;
          -moz-appearance: textfield;
          outline: none;
        }
        .rotary-overlay-value input::-webkit-outer-spin-button,
        .rotary-overlay-value input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .rotary-overlay-value input[readonly] {
          cursor: default;
        }
        .matrix-angle-value {
          display: flex;
          justify-content: center;
          margin-top: 6px;
        }
        .matrix-angle-value input {
          width: 80px;
          height: 34px;
          border: 1px solid var(--divider-color, rgba(128,128,128,0.3));
          border-radius: 8px;
          background: color-mix(in srgb, var(--card-background-color, #fff) 85%, transparent);
          color: var(--primary-text-color, #333);
          font-size: 16px;
          font-weight: 700;
          text-align: center;
          box-sizing: border-box;
          padding: 0;
          -moz-appearance: textfield;
          outline: none;
        }
        .matrix-angle-value input::-webkit-outer-spin-button,
        .matrix-angle-value input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .matrix-angle-value input[readonly] {
          cursor: default;
        }
        .capsule-angle-slot {
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .capsule-angle-input {
          width: 52px;
          height: 26px;
          border: 1px solid var(--divider-color, rgba(128,128,128,0.3));
          border-radius: 5px;
          background: transparent;
          color: var(--primary-text-color, #333);
          font-size: 13px;
          font-weight: 700;
          text-align: center;
          box-sizing: border-box;
          padding: 0;
          -moz-appearance: textfield;
          outline: none;
        }
        .capsule-angle-input::-webkit-outer-spin-button,
        .capsule-angle-input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .capsule-angle-input[readonly] {
          cursor: default;
        }
        .snap-tick {
          position: absolute;
          background: var(--secondary-text-color, #999);
          pointer-events: none;
          z-index: 1;
        }
        .snap-tick-top, .snap-tick-bottom {
          width: 6px;
          height: 3px;
          transform: translateX(-50%);
        }
        .snap-tick-top { top: 0; border-radius: 0 0 3px 3px; }
        .snap-tick-bottom { bottom: 0; border-radius: 3px 3px 0 0; }
        .snap-tick-left, .snap-tick-right {
          width: 3px;
          height: 6px;
          transform: translateY(-50%);
        }
        .snap-tick-left { left: 0; border-radius: 0 3px 3px 0; }
        .snap-tick-right { right: 0; border-radius: 3px 0 0 3px; }
        .snap-tick-corner {
          width: 5px;
          height: 5px;
          border-radius: 50%;
        }
        .angle-preview {
          width: 64px;
          height: 64px;
          cursor: pointer;
          user-select: none;
        }
        
        /* Wheel Style (and the compass dial) */
        .wheel-container {
          width: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }

        .compass-container {
          width: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
        }

        .color-wheel {
          cursor: pointer;
          border-radius: 50%;
          overflow: visible;
          max-width: 200px;
          max-height: 200px;
        }

        /* The transparent circle that takes the wheel's and dial's clicks. */
        .angle-hit {
          cursor: pointer;
        }

        /* Matrix preview style */
        .matrix-preview-container {
          width: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          cursor: pointer;
          position: relative;
        }

        .matrix-preview-frame {
          container-type: inline-size;
          max-width: 100%;
        }

        .wheel-selector {
          cursor: pointer;
          filter: drop-shadow(1px 1px 3px rgba(0,0,0,0.3));
          transition: r 0.1s ease;
        }

        .wheel-selector:hover {
          r: 5;
        }

        /* Prevent text selection during dragging */
        .color-wheel, .rect-container, .matrix-preview-container, .compass-container {
          user-select: none;
          -webkit-user-select: none;
          -moz-user-select: none;
          -ms-user-select: none;
        }

        /* Rectangle and square styles (one perimeter renderer) */
        .rect-container,
        .square-container {
          width: 100%;
          position: relative;
        }

        .rect-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }

        .color-perimeter {
          box-shadow: inset 0 0 0 1px var(--divider-color, #ddd);
          border-radius: 6px;
          margin: 0 auto;
          position: relative;
          cursor: pointer;
        }

        .perimeter-selector {
          position: absolute;
          width: 12px;
          height: 12px;
          background: var(--card-background-color, #fff);
          border: 2px solid var(--primary-text-color, #333);
          border-radius: 50%;
          transform: translate(-50%, -50%);
          cursor: pointer;
        }

        .color-rect {
          cursor: pointer;
        }

        .rect-selector {
          cursor: pointer;
          transition: r 0.2s ease;
        }

        .rect-selector:hover {
          r: 5;
        }

        /* The mode selector: the shared gallery (collection-gallery.js). */
        ${collectionGalleryStyles}
        /* "Apply to": the text or the whole panel (a choice group). */
        .gc-panel-choice {
          display: flex;
          justify-content: center;
          min-width: 0;
        }

        /* The angle control in the header row (rotary_in_header). */
        .gc-header-rotary-row {
          display: flex;
          justify-content: flex-end;
          align-items: center;
        }

        /* ── The active label (active-label.js) ──────────── */
        ${activeLabelStyles}

        /* ── Text box ───────────────────────────────────────── */
        .text-section {
          display: flex;
          gap: 8px;
          min-width: 0;
          margin: 0;
        }
        .gc-text-input {
          flex: 1 1 auto;
          min-width: 0;
          box-sizing: border-box;
          padding: 8px 12px;
          border-radius: 10px;
          border: 1px solid var(--divider-color, #d0d7de);
          background: var(--card-background-color, #fff);
          color: var(--primary-text-color, #24292f);
          font: inherit;
        }
        .gc-text-input:focus-visible {
          outline: 2px solid var(--primary-color, #0969da);
          outline-offset: 1px;
        }
        /* The Show button (any button style) beside the input, as wide as
           its content. */
        .text-section .shared-action-button {
          flex: 0 0 auto;
          width: auto;
        }

        /* ── Color mode and font selectors, grouped ─────────── */
        ${sectionLayoutStyles}

        /* ── Text settings (alignment, scrolling, speed) ────── */
        .gc-text-settings {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 0;
        }
        /* Compact: the three side by side (wrapping), icons only. */
        .gc-text-settings.gc-text-compact {
          flex-direction: row;
          flex-wrap: wrap;
        }
        .gc-text-compact > .gc-text-setting {
          flex: 1 1 auto;
        }
        .gc-scroll-row {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }
        .gc-scroll-icon {
          display: block;
        }
        /* The text does not scroll now: the choice still applies later. */
        .gc-scroll-idle {
          opacity: 0.6;
        }

        /* ── Colors: the text's and the background ─────────── */
        .gc-colors {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          min-width: 0;
        }
        .gc-color-list {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }
        /* A swatch: opens the color picker; the text's are dragged to
           reorder them (no page scroll while a finger drags one). */
        .gc-color-swatch {
          width: 32px;
          height: 32px;
          padding: 0;
          border: 1px solid var(--divider-color, #d0d7de);
          border-radius: 8px;
          cursor: pointer;
          touch-action: none;
        }
        .gc-color-swatch:focus-visible {
          outline: 2px solid var(--primary-color, #0969da);
          outline-offset: 2px;
        }
        .gc-color-swatch.dragging {
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
          z-index: 1;
        }
        .gc-background {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .gc-background-label {
          font-size: 0.85em;
          color: var(--secondary-text-color, #57606a);
        }
        .gc-color-list .shared-action-button.btn-style-icon {
          width: 32px;
          height: 32px;
          min-height: 32px;
          flex: 0 0 32px;
          padding: 0;
        }

        /* ── Font selector ──────────────────────────────────── */
        .gc-selectors-box {
          min-width: 0;
        }
        .font-section {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 0;
        }
        .gc-section-title {
          font-size: 0.85em;
          font-weight: 600;
          color: var(--secondary-text-color, #57606a);
        }

        /* ===== Capsule angle slider (shared util) ===== */
        ${getCapsuleCSS()}
        .angle-capsule-host {
          width: 100%;
          flex: 1 1 auto;
          min-width: 160px;
          margin: 0 auto;
        }

`;
