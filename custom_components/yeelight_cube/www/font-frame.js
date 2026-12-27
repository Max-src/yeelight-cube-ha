// The fonts as the lamp draws a text in them, for the Text card's font
// selector (font-selector.js): their names, the lamp's spacing
// (layout.char_advance) and a text laid out on its columns. No browser
// needed (the tests run it in Node).

/** Every font, in the integration's order (layout.py FONT_MAPS). */
export const FONT_NAMES = [
  "basic", "fat", "native", "comic", "clear", "bold",
  "compact", "tiny", "thumb", "micro", "wide", "soft",
];

/** A font's name as Home Assistant shows it (the Font select). */
export const fontLabel = (font) => font.charAt(0).toUpperCase() + font.slice(1);

/** The text a tile shows when the lamp has none. */
export const FONT_SAMPLE_TEXT = "Abc 123";

const ROWS = 5;

// A glyph's width: up to its last column (positions are row * 20 + column).
const glyphWidth = (glyph) =>
  glyph.length ? Math.max(...glyph.map((p) => p % 20)) + 1 : 0;

/** A character's glyph; an accented letter the font has none for is drawn
 * without its accent: layout.glyph_for. */
export const glyphFor = (fontMap, letter) =>
  fontMap[letter] ||
  (/\p{L}/u.test(letter) && fontMap[letter.normalize("NFD")[0]]) ||
  [];

/** Columns the cursor advances after `letter`: layout.char_advance. */
export function charAdvance(letter, glyph, metrics) {
  const width = glyphWidth(glyph || []);
  if (metrics?.monospace && (metrics.monospace_chars || "").includes(letter))
    return Math.max(metrics.advance ?? 4, width + 1);
  return width + 1;
}

/** A text's width in columns in a font, as the lamp measures it. */
export function textWidth(text, fontMap, metrics) {
  let width = 0;
  for (const letter of text) width += charAdvance(letter, glyphFor(fontMap, letter), metrics);
  return Math.max(0, width - 1);
}

// The color `factor` (0 to 1) of the way along `colors`.
function colorAt(colors, factor) {
  if (colors.length === 1) return colors[0];
  const scaled = Math.max(0, Math.min(1, factor)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(scaled));
  const t = scaled - i;
  return colors[i].map((c, k) => Math.round(c + (colors[i + 1][k] - c) * t));
}

/**
 * `text` in a font, as the lamp lays it out on `width` columns: aligned
 * when it fits, from its start when it scrolls; its colors run along the
 * text. Returns the frame (top row first, as the gallery draws it; [r, g, b]
 * colors, the lamp's background where nothing is lit), the text's width and
 * whether it fits.
 */
export function fontFrame(
  fontMap,
  metrics,
  text,
  colors,
  { width = 20, alignment = "center", background = [0, 0, 0] } = {},
) {
  const palette = colors?.length ? colors : [[255, 255, 255]];
  const total = textWidth(text, fontMap, metrics);
  const fits = total <= width;
  const offset = !fits
    ? 0
    : alignment === "left"
      ? 0
      : alignment === "right"
        ? width - total
        : Math.floor((width - total) / 2);
  const colorData = Array.from({ length: width * ROWS }, () => background);
  let cursor = offset;
  for (const letter of text) {
    if (cursor >= width) break;
    const glyph = glyphFor(fontMap, letter);
    for (const p of glyph) {
      const row = Math.floor(p / 20);
      const col = cursor + (p % 20);
      if (col < 0 || col >= width || row >= ROWS) continue;
      colorData[(ROWS - 1 - row) * width + col] = colorAt(
        palette,
        total > 1 ? (col - offset) / (total - 1) : 0,
      );
    }
    cursor += charAdvance(letter, glyph, metrics);
  }
  return { colorData, width: total, fits };
}
