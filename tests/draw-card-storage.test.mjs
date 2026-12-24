import assert from "node:assert/strict";
import test from "node:test";

// The Draw card's drawing in the browser (draw_card_storage.js): one per
// lamp, and the drawing all cards shared before handed over once.
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};

const { StorageUtils } = await import(
  "../custom_components/yeelight_cube/www/draw_card_storage.js"
);

const SHARED = "yeelight_cube_matrix";
const drawing = (width, color = "#ff0000") => {
  const cells = Array(width * 5).fill("#000000");
  cells[0] = color;
  return cells;
};

test.beforeEach(() => {
  StorageUtils.flushMatrix();
  store.clear();
});

test("each lamp keeps its own drawing", () => {
  const lite = drawing(20, "#ff0000");
  const matrix = drawing(40, "#00ff00");
  StorageUtils.saveMatrix(lite, "light.lite");
  StorageUtils.saveMatrix(matrix, "light.matrix");
  // Waiting to be written: read back as the latest.
  assert.deepEqual(StorageUtils.loadMatrix("light.lite"), lite);
  StorageUtils.flushMatrix();
  assert.deepEqual(StorageUtils.loadMatrix("light.lite"), lite);
  assert.deepEqual(StorageUtils.loadMatrix("light.matrix"), matrix);
  assert.equal(StorageUtils.loadMatrix("light.other"), null);
  assert.equal(store.has(SHARED), false, "the shared key is not written");
});

test("the shared drawing goes to a lamp of its width, then is removed", () => {
  store.set(SHARED, JSON.stringify(drawing(20)));
  assert.equal(StorageUtils.claimSharedMatrix("light.matrix", 40), null);
  assert.ok(store.has(SHARED), "left for a card of its width");
  assert.deepEqual(StorageUtils.claimSharedMatrix("light.lite", 20), drawing(20));
  assert.deepEqual(StorageUtils.loadMatrix("light.lite"), drawing(20));
  assert.equal(store.has(SHARED), false);
  assert.equal(StorageUtils.sharedMatrix(), null);
});

test("any width takes it when no card of its width did", () => {
  store.set(SHARED, JSON.stringify(drawing(20)));
  assert.deepEqual(
    StorageUtils.claimSharedMatrix("light.matrix", 40, { anyWidth: true }),
    drawing(20),
  );
  assert.equal(store.has(SHARED), false);
});

test("a lamp with its own drawing leaves the shared one", () => {
  store.set(SHARED, JSON.stringify(drawing(20)));
  StorageUtils.saveMatrix(drawing(20, "#0000ff"), "light.lite");
  assert.equal(StorageUtils.claimSharedMatrix("light.lite", 20), null);
  assert.deepEqual(StorageUtils.loadMatrix("light.lite"), drawing(20, "#0000ff"));
  assert.ok(store.has(SHARED));
});

test("an empty or unreadable shared drawing is dropped", () => {
  store.set(SHARED, JSON.stringify(Array(100).fill("#000000")));
  assert.equal(StorageUtils.sharedMatrix(), null);
  assert.equal(store.has(SHARED), false);
  store.set(SHARED, "not json");
  assert.equal(StorageUtils.sharedMatrix(), null);
  assert.equal(store.has(SHARED), false);
});
