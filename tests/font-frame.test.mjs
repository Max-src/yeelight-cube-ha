import assert from "node:assert/strict";
import test from "node:test";
import {
  fontFrame,
  textWidth,
} from "../custom_components/yeelight_cube/www/font-frame.js";

// Two glyphs: "I" one column (all 5 rows), "-" two columns on the middle row.
const FONT = { I: [0, 20, 40, 60, 80], "-": [40, 41], " ": [] };

test("a text's width follows the lamp's spacing (glyph + 1 gap, no last gap)", () => {
  assert.equal(textWidth("I", FONT), 1);
  assert.equal(textWidth("I-I", FONT), 1 + 1 + 2 + 1 + 1);
  // A character the font lacks advances one column, as on the lamp.
  assert.equal(textWidth("I?I", FONT), 4);
  // Monospace characters (Native's digits) keep their fixed advance.
  assert.equal(textWidth("II", FONT, { monospace: true, monospace_chars: "I", advance: 4 }), 7);
});

test("a tile aligns a text that fits, starts one that scrolls at its beginning", () => {
  const lit = (frame) => frame.colorData.flatMap((c, i) => (c[0] ? [i] : []));
  // Top row first: the "I" of a 20-wide frame on column 0, 19, or 9.
  assert.deepEqual(lit(fontFrame(FONT, null, "I", [[255, 0, 0]], { alignment: "left" })), [0, 20, 40, 60, 80]);
  assert.deepEqual(lit(fontFrame(FONT, null, "I", [[255, 0, 0]], { alignment: "right" })), [19, 39, 59, 79, 99]);
  assert.deepEqual(lit(fontFrame(FONT, null, "I", [[255, 0, 0]])), [9, 29, 49, 69, 89]);
  const wide = fontFrame(FONT, null, "I ".repeat(15), [[255, 0, 0]], { alignment: "right" });
  assert.equal(wide.fits, false);
  assert.equal(wide.width, 44);
  assert.equal(lit(wide)[0], 0);
});

test("a tile's colors run along the text, the background elsewhere", () => {
  const frame = fontFrame(FONT, null, "I-I", [[255, 0, 0], [0, 0, 255]], {
    alignment: "left",
    background: [1, 2, 3],
  });
  assert.deepEqual(frame.colorData[0], [255, 0, 0]);
  assert.deepEqual(frame.colorData[5], [0, 0, 255]);
  assert.deepEqual(frame.colorData[1], [1, 2, 3]);
  // A frame as wide as a longer Cube Matrix.
  assert.equal(fontFrame(FONT, null, "I", [[9, 9, 9]], { width: 30 }).colorData.length, 150);
});
