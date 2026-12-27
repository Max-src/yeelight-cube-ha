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

test("each lamp keeps its own view and gallery filter", () => {
  // The ones all cards shared before: where a lamp without its own starts.
  store.set("yeelight_cube_matrix_view", "true");
  store.set(
    "yeelight_cube_pixel_art_orientation",
    JSON.stringify({ value: "vertical", byDefault: "all" }),
  );
  StorageUtils.saveDrawingView("light.lite", false);
  StorageUtils.saveArtOrientation("light.lite", "horizontal", "all");
  assert.equal(StorageUtils.loadDrawingView("light.lite"), false);
  assert.equal(StorageUtils.loadDrawingView("light.matrix"), true);
  assert.equal(StorageUtils.loadArtOrientation("light.lite", "all"), "horizontal");
  assert.equal(StorageUtils.loadArtOrientation("light.matrix", "all"), "vertical");
  // Picked under another default: that default shows.
  assert.equal(StorageUtils.loadArtOrientation("light.lite", "lamp"), null);
  assert.equal(store.get("yeelight_cube_matrix_view"), "true", "no longer written");
});

test("what is kept for a lamp follows its rename", () => {
  const known = new Set(["light.lite", "light.matrix"]);
  const exists = (id) => known.has(id);
  const follow = (device, entity) =>
    StorageUtils.followRenamedLamp(device, entity, exists);
  follow("dev1", "light.lite");
  follow("dev2", "light.matrix");
  StorageUtils.saveMatrix(drawing(20), "light.lite"); // still waiting to be written
  StorageUtils.saveDrawingView("light.lite", true);
  StorageUtils.saveArtOrientation("light.lite", "vertical", "all");
  known.delete("light.lite");
  known.add("light.desk");
  follow("dev1", "light.desk");
  assert.deepEqual(StorageUtils.loadMatrix("light.desk"), drawing(20));
  assert.equal(StorageUtils.loadDrawingView("light.desk"), true);
  assert.equal(StorageUtils.loadArtOrientation("light.desk", "all"), "vertical");
  assert.equal(StorageUtils.loadMatrix("light.lite"), null);
  assert.equal(StorageUtils.loadMatrix("light.matrix"), null);

  // Another entity of the same device, the first still there: nothing moves.
  known.add("light.second");
  follow("dev1", "light.second");
  assert.equal(StorageUtils.loadMatrix("light.second"), null);
  assert.deepEqual(StorageUtils.loadMatrix("light.desk"), drawing(20));

  // The new id has a drawing of its own already: both are left as they are.
  follow("dev1", "light.desk");
  StorageUtils.saveMatrix(drawing(20, "#0000ff"), "light.lamp");
  known.delete("light.desk");
  follow("dev1", "light.lamp");
  assert.deepEqual(StorageUtils.loadMatrix("light.lamp"), drawing(20, "#0000ff"));
  assert.deepEqual(StorageUtils.loadMatrix("light.desk"), drawing(20));
});

test("an empty or unreadable shared drawing is dropped", () => {
  store.set(SHARED, JSON.stringify(Array(100).fill("#000000")));
  assert.equal(StorageUtils.sharedMatrix(), null);
  assert.equal(store.has(SHARED), false);
  store.set(SHARED, "not json");
  assert.equal(StorageUtils.sharedMatrix(), null);
  assert.equal(store.has(SHARED), false);
});
