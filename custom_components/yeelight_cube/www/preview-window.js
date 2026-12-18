/**
 * Which items of a gallery layout that shows one item at a time draw their
 * full preview: the Wheel (wheel-picker.js) and the Album
 * (album-view-coverflow.js) show every item, without pages, and a preview is
 * a grid of 100 cells or more (500 pixel arts: 50,000 cells, every one
 * restyled on each step). Only the items within `radius` places of the
 * centred one draw it; the others draw a placeholder (gallery-layouts.js)
 * in a box the layout sizes itself, so nothing moves.
 *
 * A radius of null or undefined (a layout that does not say) draws them all.
 */
export function inPreviewWindow(index, centre, radius) {
  return radius == null || Math.abs(index - centre) <= radius;
}

/** The Album's radius: its cards further than 3 places from the centre are
 * hidden (opacity 0), plus the one fading out after a step. */
export const ALBUM_PREVIEW_RADIUS = 4;
