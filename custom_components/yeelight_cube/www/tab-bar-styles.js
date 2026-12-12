// The shared tab bar's styles (tab-bar.js), part of the shared button styles
// (action-button-utils.js actionButtonStyles): every card that has buttons
// can show a choice group as tabs (action-button-ui.js renderChoiceGroup).
export const tabBarStyles = `
  .yc-tabs {
    position: relative;
    display: flex;
    width: 100%;
    box-sizing: border-box;
    padding: 3px;
    border-radius: 10px;
    background: color-mix(
      in srgb,
      var(--primary-color, #1976d2) 8%,
      var(--card-background-color, #fff)
    );
  }
  .yc-tabs-thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px) / var(--yc-tab-count, 1));
    border-radius: 8px;
    background: var(--card-background-color, #fff);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
    transform: translateX(calc(var(--yc-tab-index, 0) * 100%));
    transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    pointer-events: none;
  }
  .yc-tab {
    position: relative;
    z-index: 1;
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    font: inherit;
    font-size: 0.88em;
    font-weight: 500;
    color: var(--secondary-text-color, #666);
    cursor: pointer;
    white-space: nowrap;
    user-select: none;
    transition: color 0.2s ease;
  }
  .yc-tab-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Icons only: the label stays for assistive technology. */
  .yc-tabs-icons-only .yc-tab-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .yc-tab:hover:not(.active) {
    color: var(--primary-text-color, #444);
  }
  .yc-tab.active {
    color: var(--primary-color, #03a9f4);
    font-weight: 600;
  }
  .yc-tab:disabled {
    cursor: default;
    opacity: 0.5;
  }
  .yc-tab:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: -2px;
  }
  .yc-tabs[data-shape="round"],
  .yc-tabs[data-shape="round"] .yc-tabs-thumb,
  .yc-tabs[data-shape="round"] .yc-tab {
    border-radius: 999px;
  }
  .yc-tabs[data-shape="square"],
  .yc-tabs[data-shape="square"] .yc-tabs-thumb,
  .yc-tabs[data-shape="square"] .yc-tab {
    border-radius: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .yc-tabs-thumb {
      transition: none;
    }
  }
`;
