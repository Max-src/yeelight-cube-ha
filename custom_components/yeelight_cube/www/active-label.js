// The active label: what a card's lamp shows now (the Clock's style, the
// Text card's color mode and font), as chips, the same on every card; on
// the left, centred or on the right (active_label_align). Each card's
// editor sets it in its Global Settings (renderActiveLabelSettings).
import { html, nothing } from "./lib/lit-all.js";
import { createButtonGroup } from "./button-group-utils.js";

export const ACTIVE_LABEL_ALIGNMENTS = Object.freeze([
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
]);

const JUSTIFY = { left: "flex-start", center: "center", right: "flex-end" };

/**
 * The chips (`chips`: [{ text, title, id? }], empty ones left out), or
 * nothing when there is none.
 */
export function renderActiveLabels(config, chips) {
  const shown = chips.filter((chip) => chip?.text);
  if (!shown.length) return nothing;
  const align = JUSTIFY[config?.active_label_align] || JUSTIFY.left;
  return html`<div class="yc-active-labels" style=${`justify-content:${align}`}>
    ${shown.map(
      (chip) => html`<div class="yc-active-label" id=${chip.id || nothing} title=${chip.title || nothing}>
        <span class="yc-active-label-dot"></span>
        <span class="yc-active-label-text">${chip.text}</span>
      </div>`,
    )}
  </div>`;
}

/** The label's alignment in a card's editor (under its switches). */
export function renderActiveLabelSettings(config, onChange) {
  return html`<div class="form-row">
    <label>Active Label Alignment</label>
    ${createButtonGroup(
      ACTIVE_LABEL_ALIGNMENTS,
      config.active_label_align || "left",
      (event) => onChange("active_label_align", event.currentTarget.dataset.value),
    )}
  </div>`;
}

export const activeLabelStyles = `
  .yc-active-labels {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    width: 100%;
  }
  .yc-active-label {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--primary-color, #0969da) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--primary-color, #0969da) 30%, transparent);
    color: var(--primary-text-color, #24292f);
    font-size: 0.8em;
    font-weight: 600;
  }
  .yc-active-label-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--primary-color, #0969da);
  }
`;
