import assert from "node:assert/strict";
import test from "node:test";

// The Draw card's Area Fill (draw_card_matrix_1d.js): it fills from the cell
// pressed, with or without a hover before (a tap has none).
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { MatrixOperations1D } = await import(
  "../custom_components/yeelight_cube/www/draw_card_matrix_1d.js"
);

// A 20 x 5 drawing: column 0 red, the rest off.
function card() {
  const matrix = Array(100).fill("#000000");
  for (let row = 0; row < 5; row++) matrix[row * 20] = "#ff0000";
  const c = {
    matrix,
    selectedColor: "#00ff00",
    areaFillMode: true,
    previewFillArea: new Set(),
    _matrixHistory: [],
    stored: 0,
    requestUpdate() {},
  };
  c.ops = new MatrixOperations1D(c);
  c.ops.saveMatrix = () => (c.stored += 1);
  return c;
}

const filled = (c) => c.matrix.filter((color) => color === "#00ff00").length;

test("a tap fills the area of the cell tapped, not the one hovered before", () => {
  const c = card();
  c.ops.onMatrixMouseOver(0); // the red column, hovered earlier
  c.ops.onMatrixMouseLeave();
  c.ops.onMatrixMouseOver(0);
  c.ops.onMatrixClick(5); // tapped in the off area, no hover there
  assert.equal(c.matrix[0], "#ff0000", "the red column is untouched");
  assert.equal(c.matrix[5], "#00ff00");
  assert.equal(filled(c), 95);
  assert.equal(c._matrixHistory.length, 1);
  assert.equal(c.stored, 1);
});

test("a click after its hover fills that area, as before", () => {
  const c = card();
  c.ops.onMatrixMouseOver(40);
  assert.equal(c.previewFillArea.size, 5, "the preview shows the red column");
  c.ops.onMatrixClick(40);
  assert.equal(filled(c), 5);
  assert.equal(c.previewFillArea.size, 0);
});
