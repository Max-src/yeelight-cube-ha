// UI rendering helpers for Yeelight Cube Draw Card
import { html, nothing } from "./lib/lit-all.js";
import { isBlackPixel } from "./draw_utils.js";

export function renderMatrixPixel(
  idx,
  color,
  pixelStyle,
  previewStyle,
  handlers,
  ignoreBlackPixels = false,
  absent = false,
  cursor = false,
) {
  // Check if pixel is black and should be ignored
  let displayColor = color || "#000000";
  if (ignoreBlackPixels && isBlackPixel(displayColor)) {
    displayColor = "transparent";
  }

  const styleClass =
    pixelStyle === "circle"
      ? "round"
      : pixelStyle === "rounded"
        ? "rounded"
        : "square";

  return html`
    <div
      class="pixel ${styleClass} ${color ? "active" : ""} ${absent ? "absent" : ""}${cursor ? " kb-cursor" : ""}"
      title=${absent ? "Not shown as a pixel: no module here, or a spot (one light for its area)" : nothing}
      style="background:${displayColor};${previewStyle}"
      @mousedown=${handlers.onMouseDown}
      @contextmenu=${handlers.onContextMenu}
      @click=${handlers.onClick}
      @mouseover=${handlers.onMouseOver}
      @mouseleave=${handlers.onMouseLeave}
    ></div>
  `;
}
