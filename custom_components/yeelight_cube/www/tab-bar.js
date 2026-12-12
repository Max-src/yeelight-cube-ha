// The shared tab bar (a segmented control with a sliding thumb), used by the
// section layouts' tabs and every choice group shown as tabs
// (action-button-ui.js renderChoiceGroup). Its
// styles come with the shared button styles (actionButtonStyles).
import { html, nothing } from "./lib/lit-all.js";

/**
 * A row of tabs, one selected.
 * @param {Object} p
 * @param {Array<{key: string, label: string, icon?: *, title?: string, extra?: *, disabled?: boolean}>} p.tabs
 *   `icon` before the label, `extra` after it (e.g. a change indicator)
 * @param {string} p.active - the selected tab's key
 * @param {Function} [p.onSelect] - (key) when a tab is picked (click or
 *   keys). Without it a click is left to the row's own handler (each tab
 *   carries its key in data-value) and the keys click the tab they move to.
 * @param {boolean} [p.noneActive] - no tab selected when `active` is none of
 *   them (else the first is)
 * @param {string} [p.shape] - "rounded" (default), "round" or "square"
 * @param {string} [p.label] - what the tabs choose, for assistive technology
 * @param {string} [p.className] - extra classes on the bar
 * @param {string} [p.content] - what each tab shows, as the action buttons
 *   (action-button-utils.js actionButtonContentChoices): "icon_text"
 *   (default), "icon" (the label then names it for assistive technology and
 *   in its tooltip) or "text"
 */
export function tabBar({
  tabs,
  active,
  onSelect,
  shape = "rounded",
  label,
  className = "",
  content = "icon_text",
  noneActive = false,
}) {
  const icons = content !== "text";
  const iconsOnly = content === "icon" && tabs.every((tab) => tab.icon);
  const found = tabs.findIndex((tab) => tab.key === active);
  const index = found < 0 && !noneActive ? 0 : found;
  // The tab that takes the keyboard focus: the selected one, else the first
  // that can be picked.
  const focusIndex = index >= 0 ? index : Math.max(0, tabs.findIndex((tab) => !tab.disabled));
  const pick = (i, button) => (onSelect ? onSelect(tabs[i].key) : button?.click());
  // Arrow keys, Home and End move between the tabs (and select them).
  const onKeyDown = (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    let next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : step
            ? (focusIndex + step + tabs.length) % tabs.length
            : -1;
    if (next < 0) return;
    // Over the tabs that cannot be picked, in the way the key goes.
    const by = step || (event.key === "Home" ? 1 : -1);
    for (let tries = 0; tabs[next]?.disabled && tries < tabs.length; tries++)
      next = (next + by + tabs.length) % tabs.length;
    if (tabs[next]?.disabled) return;
    event.preventDefault();
    const button = event.currentTarget.querySelectorAll('[role="tab"]')[next];
    pick(next, button);
    button?.focus();
  };
  return html`<div
    class="yc-tabs${iconsOnly ? " yc-tabs-icons-only" : ""} ${className}"
    role="tablist"
    aria-label=${label || nothing}
    data-shape=${shape}
    style="--yc-tab-count:${tabs.length};--yc-tab-index:${Math.max(0, index)}"
    @keydown=${onKeyDown}
  >
    ${index >= 0 ? html`<div class="yc-tabs-thumb"></div>` : nothing}
    ${tabs.map(
      (tab, i) => html`<button
        type="button"
        role="tab"
        class="yc-tab${i === index ? " active" : ""}"
        aria-selected=${i === index ? "true" : "false"}
        tabindex=${i === focusIndex ? "0" : "-1"}
        title=${tab.title ?? tab.label}
        data-tab=${tab.key}
        data-value=${tab.key}
        ?disabled=${!!tab.disabled}
        @click=${onSelect ? () => onSelect(tab.key) : nothing}
      >
        ${icons && tab.icon ? html`<span class="yc-tab-icon">${tab.icon}</span>` : nothing}
        <span class="yc-tab-label">${tab.label}</span>${tab.extra ?? nothing}
      </button>`,
    )}
  </div>`;
}
