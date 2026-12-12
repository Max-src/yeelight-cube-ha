// The lamp's text modes (light_actions_display.GRADIENT_PREVIEW_MODES: the
// Text card's color modes, every Matrix mode but Custom Draw), in the order
// the card lists them. One list for the card, its editor and its text input.
export const TEXT_MODES = Object.freeze([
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
]);
