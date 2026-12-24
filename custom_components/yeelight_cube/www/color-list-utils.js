// Small helpers shared by the color list editor card and its mixins.

// Item selectors of the list layouts that reorder by moving their own items.
export const ITEM_DRAG_SELECTORS = {
  compact: ".compact-item",
  chips: ".chip-item",
  tiles: ".tile-item",
  rows: ".row-item",
};

/** Cards per row of the hand layout (rendered and dragged): what the Size
 * (%, 70 unset) fits in ~600 px, 3 to 10. */
export function handCardsPerRow(size) {
  const width = 171.43 * ((Number(size) || 70) / 100);
  return Math.max(3, Math.min(10, Math.floor(600 / (width + 30))));
}

export const isRgb = (color) =>
  Array.isArray(color) &&
  color.length === 3 &&
  color.every((v) => typeof v === "number");
