import assert from "node:assert/strict";
import test from "node:test";

// The cards' keyboard use in one place (keyboard-access.js), and the Draw
// card's grid on it (draw_card_events.js).
import {
  activateOnKey,
  cellLabel,
  gridStep,
  handleGridKey,
  handleListKey,
  isActivationKey,
  itemLabel,
  listStep,
  moveItem,
  reorderStep,
  rowStep,
} from "../custom_components/yeelight_cube/www/keyboard-access.js";
import {
  matrixCursor,
  matrixCursorLabel,
  onMatrixKeyDown,
  paintAt,
} from "../custom_components/yeelight_cube/www/draw_card_events.js";

// A keydown as the handlers see it (preventDefault / stopPropagation noted).
const key = (name, modifiers = {}) => {
  const event = {
    key: name,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...modifiers,
    prevented: false,
    stopped: false,
    preventDefault() {
      event.prevented = true;
    },
    stopPropagation() {
      event.stopped = true;
    },
  };
  return event;
};

test("Enter and Space activate, other keys do not", () => {
  assert.ok(isActivationKey(key("Enter")));
  assert.ok(isActivationKey(key(" ")));
  assert.ok(isActivationKey(key("Spacebar")));
  assert.ok(!isActivationKey(key("a")));
  assert.ok(!isActivationKey(key("ArrowDown")));
});

test("activateOnKey runs on Enter / Space only, their default prevented", () => {
  const seen = [];
  const listener = activateOnKey((event) => seen.push(event.key));
  const enter = key("Enter");
  listener(enter);
  const tab = key("Tab");
  listener(tab);
  assert.deepEqual(seen, ["Enter"]);
  assert.ok(enter.prevented);
  assert.ok(!tab.prevented && !tab.stopped);
  // stopOthers: a control inside an item keeps the item's keys to itself.
  const inside = activateOnKey(() => {}, { stopOthers: true });
  const arrow = key("ArrowLeft");
  inside(arrow);
  assert.ok(arrow.stopped && !arrow.prevented);
});

test("gridStep: arrows one cell within the edges, Home / End the row's ends", () => {
  const at = { x: 3, y: 2 };
  assert.deepEqual(gridStep(at, key("ArrowRight"), 20, 5), { x: 4, y: 2 });
  assert.deepEqual(gridStep(at, key("ArrowLeft"), 20, 5), { x: 2, y: 2 });
  assert.deepEqual(gridStep(at, key("ArrowUp"), 20, 5), { x: 3, y: 1 });
  assert.deepEqual(gridStep(at, key("ArrowDown"), 20, 5), { x: 3, y: 3 });
  assert.deepEqual(gridStep({ x: 0, y: 0 }, key("ArrowLeft"), 20, 5), { x: 0, y: 0 });
  assert.deepEqual(gridStep({ x: 19, y: 4 }, key("ArrowDown"), 20, 5), { x: 19, y: 4 });
  assert.deepEqual(gridStep(at, key("Home"), 20, 5), { x: 0, y: 2 });
  assert.deepEqual(gridStep(at, key("End"), 20, 5), { x: 19, y: 2 });
  assert.deepEqual(gridStep(at, key("Home", { ctrlKey: true }), 20, 5), { x: 0, y: 0 });
  assert.deepEqual(gridStep(at, key("End", { ctrlKey: true }), 20, 5), { x: 19, y: 4 });
  // A position off a smaller grid (the view turned) comes back on it.
  assert.deepEqual(gridStep({ x: 15, y: 2 }, key("ArrowDown"), 5, 20), { x: 4, y: 3 });
  assert.equal(gridStep(at, key("a"), 20, 5), null);
  assert.equal(gridStep(at, key("ArrowLeft", { altKey: true }), 20, 5), null);
});

test("listStep: the orientation's arrows, Home / End, wrap", () => {
  assert.equal(listStep(2, 5, key("ArrowDown"), { orientation: "vertical" }), 3);
  assert.equal(listStep(2, 5, key("ArrowRight"), { orientation: "vertical" }), null);
  assert.equal(listStep(2, 5, key("ArrowLeft"), { orientation: "horizontal" }), 1);
  assert.equal(listStep(2, 5, key("ArrowUp"), { orientation: "horizontal" }), null);
  assert.equal(listStep(2, 5, key("ArrowUp")), 1);
  assert.equal(listStep(2, 5, key("ArrowRight")), 3);
  assert.equal(listStep(4, 5, key("ArrowDown")), 4);
  assert.equal(listStep(4, 5, key("ArrowDown"), { wrap: true }), 0);
  assert.equal(listStep(0, 5, key("ArrowUp"), { wrap: true }), 4);
  assert.equal(listStep(2, 5, key("Home")), 0);
  assert.equal(listStep(2, 5, key("End")), 4);
  assert.equal(listStep(2, 0, key("End")), null);
  assert.equal(listStep(2, 5, key("ArrowDown", { altKey: true })), null);
});

test("reorderStep and moveItem: Alt + arrows move an item one place", () => {
  assert.equal(reorderStep(key("ArrowLeft", { altKey: true })), -1);
  assert.equal(reorderStep(key("ArrowDown", { altKey: true })), 1);
  assert.equal(reorderStep(key("ArrowDown", { altKey: true }), "horizontal"), null);
  assert.equal(reorderStep(key("ArrowLeft")), null);
  assert.equal(reorderStep(key("ArrowLeft", { altKey: true, ctrlKey: true })), null);
  const list = ["a", "b", "c", "d"];
  assert.deepEqual(moveItem(list, 1, 2), ["a", "c", "b", "d"]);
  assert.deepEqual(moveItem(list, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(list, 0, 9), ["b", "c", "d", "a"]);
  assert.deepEqual(moveItem(list, 7, 0), list);
  assert.deepEqual(list, ["a", "b", "c", "d"], "the list itself is kept");
});

test("handleListKey: moves, activates, reorders, and leaves other keys", () => {
  const seen = [];
  const options = {
    index: 1,
    count: 3,
    move: (next) => seen.push(["move", next]),
    activate: (index) => seen.push(["activate", index]),
    reorder: (step) => seen.push(["reorder", step]),
  };
  for (const event of [
    key("ArrowRight"),
    key(" "),
    key("ArrowLeft", { altKey: true }),
    key("End"),
  ])
    assert.ok(handleListKey(event, options) && event.prevented, event.key);
  const tab = key("Tab");
  assert.ok(!handleListKey(tab, options) && !tab.prevented);
  // Without activate, Enter is left to the page (the gallery clicks it).
  const enter = key("Enter");
  assert.ok(!handleListKey(enter, { ...options, activate: undefined }) && !enter.prevented);
  assert.deepEqual(seen, [
    ["move", 2],
    ["activate", 1],
    ["reorder", -1],
    ["move", 2],
  ]);
});

test("handleGridKey: arrows move the cursor, Enter / Space activate it", () => {
  const seen = [];
  const options = {
    cols: 3,
    rows: 2,
    position: { x: 2, y: 0 },
    move: (next) => seen.push(["move", next]),
    activate: (position) => seen.push(["activate", position]),
  };
  const edge = key("ArrowRight");
  assert.ok(handleGridKey(edge, options) && edge.prevented, "an edge keeps the key (no page scroll)");
  handleGridKey(key("ArrowDown"), options);
  handleGridKey(key("Enter"), options);
  assert.ok(!handleGridKey(key("x"), options));
  assert.deepEqual(seen, [
    ["move", { x: 2, y: 1 }],
    ["activate", { x: 2, y: 0 }],
  ]);
});

test("labels read out", () => {
  assert.equal(cellLabel(2, 1, "red"), "Column 3, row 2, red");
  assert.equal(cellLabel(0, 0), "Column 1, row 1");
  assert.equal(itemLabel("Color", 1, 5, "#ff0000"), "Color 2 of 5, #ff0000");
});

// A Draw card as the grid's keys use it: a 3 x 2 view of a 6-pixel drawing.
function drawCard(tool = "pencil") {
  const c = {
    matrix: ["#000000", "#ff0000", "#000000", "#000000", "#000000", "#000000"],
    selectedColor: "#00ff00",
    pencilMode: tool === "pencil",
    eraserMode: tool === "eraser",
    areaFillMode: tool === "fill",
    history: 0,
    hovered: [],
    clicked: [],
    updates: 0,
    _drawingView: () => ({ cols: 3, rows: 2, source: [0, 1, 2, 3, 4, 5] }),
    _pushMatrixHistory() {
      c.history += 1;
    },
    _setPixel(idx) {
      c.matrix[idx] = c.selectedColor;
    },
    matrixOperations: {
      erasePixel: (_event, idx) => (c.matrix[idx] = "#000000"),
    },
    _onMatrixMouseOver: (idx) => c.hovered.push(idx),
    _onMatrixClick: (idx) => c.clicked.push(idx),
    requestUpdate() {
      c.updates += 1;
    },
  };
  return c;
}

test("Draw grid: arrows move the cursor, Enter paints there (one Undo step)", () => {
  const c = drawCard();
  assert.deepEqual(matrixCursor(c), { x: 0, y: 0 });
  onMatrixKeyDown(c, key("ArrowRight"));
  onMatrixKeyDown(c, key("ArrowDown"));
  assert.deepEqual(matrixCursor(c), { x: 1, y: 1 });
  assert.deepEqual(c.hovered, [1, 4], "a fill's area follows the cursor");
  assert.equal(matrixCursorLabel(c), "Column 2, row 2, off");
  onMatrixKeyDown(c, key("Enter"));
  assert.equal(c.matrix[4], "#00ff00");
  assert.equal(c.history, 1);
  assert.equal(matrixCursorLabel(c), "Column 2, row 2, lime");
  // The same color again changes nothing: no Undo step.
  onMatrixKeyDown(c, key(" "));
  assert.equal(c.history, 1);
  // A pixel the lamp does not show is said so.
  assert.equal(
    matrixCursorLabel(c, c._drawingView(), [false, false, false, false, true, false]),
    "Column 2, row 2, lime, not shown on the lamp",
  );
});

test("Draw grid: the cursor stays on the view when it turns", () => {
  const c = drawCard();
  c._matrixCursor = { x: 2, y: 1 };
  assert.deepEqual(matrixCursor(c, { cols: 2, rows: 3, source: [] }), { x: 1, y: 1 });
});

test("Draw grid: Enter uses the eraser, and the fill tools as a click", () => {
  const eraser = drawCard("eraser");
  paintAt(eraser, 1);
  assert.equal(eraser.matrix[1], "#000000");
  assert.equal(eraser.history, 1);
  const fill = drawCard("fill");
  paintAt(fill, 3);
  assert.deepEqual([fill.hovered, fill.clicked, fill.history], [[3], [3], 0]);
});

// Boxes of `width` x `height` at [column, top].
const boxesAt = (places, width = 100, height = 40) =>
  places.map(([column, top, tall = height]) => ({
    left: column * (width + 10),
    right: column * (width + 10) + width,
    top,
    bottom: top + tall,
  }));

test("rowStep: the item over or under, the nearest in a shorter row", () => {
  // 0 1 2 / 3 4 5 / 6
  const grid = boxesAt([[0, 0], [1, 0], [2, 0], [0, 50], [1, 50], [2, 50], [0, 100]]);
  assert.equal(rowStep(grid, 1, 1), 4);
  assert.equal(rowStep(grid, 4, -1), 1);
  assert.equal(rowStep(grid, 3, 1), 6);
  assert.equal(rowStep(grid, 5, 1), 6);
  assert.equal(rowStep(grid, 6, -1), 3);
  // The first and last rows stay.
  assert.equal(rowStep(grid, 2, -1), 2);
  assert.equal(rowStep(grid, 6, 1), 6);
  // One row: no answer (up / down then go to the previous / next item).
  assert.equal(rowStep(grid.slice(0, 3), 1, 1), null);
  assert.equal(rowStep(grid.slice(0, 1), 0, -1), null);
});

test("rowStep: tiles of different heights, one grown under the pointer", () => {
  // A tall tile (0) beside two stacked ones (1 over 2), 3 under the tall one.
  const packed = boxesAt([[0, 0, 90], [1, 0], [1, 50], [0, 100]]);
  assert.equal(rowStep(packed, 1, 1), 2);
  assert.equal(rowStep(packed, 0, 1), 3);
  assert.equal(rowStep(packed, 3, -1), 0);
  assert.equal(rowStep(packed, 2, -1), 1);
  // Grown 6 px each way, over its neighbour's edge: still the next row.
  const grown = boxesAt([[0, 0], [0, 42]]);
  grown[0] = { left: -6, right: 106, top: -6, bottom: 46 };
  assert.equal(rowStep(grown, 0, 1), 1);
});

test("handleListKey: up / down by rows with boxes, the rest unchanged", () => {
  const boxes = () => boxesAt([[0, 0], [1, 0], [0, 50], [1, 50]]);
  const press = (event, index, more = {}) => {
    let moved = null;
    handleListKey(event, { index, count: 4, move: (next) => (moved = next), boxes, ...more });
    return moved;
  };
  assert.equal(press(key("ArrowDown"), 1), 3);
  assert.equal(press(key("ArrowUp"), 2), 0);
  assert.equal(press(key("ArrowRight"), 1), 2);
  assert.equal(press(key("End"), 0), 3);
  assert.equal(press(key("ArrowDown"), 1, { boxes: undefined }), 2);
  // A held modifier is the browser's.
  assert.equal(press(key("ArrowDown", { ctrlKey: true }), 1), null);
  // On the last row: used, nowhere to go.
  const down = key("ArrowDown");
  assert.equal(press(down, 3), null);
  assert.ok(down.prevented);
});
