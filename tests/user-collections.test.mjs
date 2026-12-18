import test from "node:test";
import assert from "node:assert/strict";

const {
  USER_COLLECTIONS,
  CollectionStore,
  collectionItems,
  collectionThumbnail,
  singleMove,
} = await import("../custom_components/yeelight_cube/www/user-collections.js");
const { pixelArtColorData, pixelArtDisplayIndex } = await import(
  "../custom_components/yeelight_cube/www/pixel-art-utils.js"
);

const items = ["A", "B", "C", "D"].map((name) => ({ name }));

test("one drag or arrow press becomes one guarded move", () => {
  // Drag D to the top, A to the end, and an arrow swap.
  assert.deepEqual(singleMove([3, 0, 1, 2], items), {
    from_idx: 3,
    to_idx: 0,
    expected_name: "D",
  });
  assert.deepEqual(singleMove([1, 2, 3, 0], items), {
    from_idx: 0,
    to_idx: 3,
    expected_name: "A",
  });
  assert.deepEqual(singleMove([0, 2, 1, 3], items), {
    from_idx: 2,
    to_idx: 1,
    expected_name: "C",
  });
  // No change, or more than one item moved: not a single move.
  assert.equal(singleMove([0, 1, 2, 3], items), null);
  assert.equal(singleMove([1, 0, 3, 2], items), null);
});

test("collections are read from their sensor, with its count", () => {
  const hass = {
    states: {
      "sensor.yeelight_cube_color_palettes": {
        attributes: { count: 1, palettes_v2: items.slice(0, 2) },
      },
      "sensor.art": { attributes: { pixel_arts: items } },
    },
  };
  // Found without a configured sensor; the array may be ahead of the count.
  assert.deepEqual(collectionItems(hass, {}, "palettes"), {
    items: items.slice(0, 2),
    count: 1,
  });
  assert.deepEqual(
    collectionItems(hass, { pixelart_sensor: "sensor.art" }, "pixel_arts"),
    { items, count: 4 },
  );
  assert.deepEqual(collectionItems({ states: {} }, {}, "pixel_arts"), {
    items: [],
    count: 0,
  });
  assert.deepEqual(
    Object.values(USER_COLLECTIONS).map((kind) => kind.moveService),
    ["move_palette", "move_pixel_art"],
  );
});

test("thumbnails: a palette's blend, a pixel art's picture", () => {
  assert.match(
    collectionThumbnail("palettes", { colors: [[255, 0, 0]] }),
    /background:linear-gradient\(to right, rgb\(255,0,0\), rgb\(255,0,0\)\)/,
  );
  const colors = pixelArtColorData({
    pixels: [
      { position: [1, 99], color: [1, 2, 3] },
      { position: 120, color: [9, 9, 9] },
    ],
  });
  assert.equal(colors.length, 100);
  // Stored rows count from the lamp's bottom row; previews draw top first:
  // position 1 (bottom row) is shown at 81, position 99 (top row) at 19.
  assert.deepEqual(
    [colors[1], colors[81], colors[19], colors[99]],
    [[0, 0, 0], [1, 2, 3], [1, 2, 3], [0, 0, 0]],
  );
});

test("pixel-art positions: lamp rows from the bottom, previews from the top", () => {
  assert.deepEqual([0, 19, 20, 99].map(pixelArtDisplayIndex), [80, 99, 60, 19]);
});

// A Home Assistant whose sensor state and REST answers the test controls.
function storeHass(attributes, rest = []) {
  return {
    states: { "sensor.pal": { state: "1", attributes } },
    callApi: async () => ({ attributes: rest.shift() ?? attributes }),
    callService: async () => {},
  };
}

test("the store fetches a new content's array before showing it", async () => {
  const config = { palette_sensor: "sensor.pal" };
  // The state announces new content but still carries the old array.
  const hass = storeHass(
    { count: 1, content_hash: "new", palettes_v2: [{ name: "Old" }] },
    [{ count: 1, content_hash: "new", palettes_v2: [{ name: "New" }] }],
  );
  const renders = [];
  const store = new CollectionStore("palettes", { onChange: () => renders.push(1) });
  assert.equal(store.update(hass, config), true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(store.items(hass, config), [{ name: "New" }]);
  assert.equal(renders.length, 1);
  // The same content again: nothing to do.
  assert.equal(store.update(hass, config), false);
});

test("the store waits for the content it expects, then a sensor without hash", async () => {
  const config = { palette_sensor: "sensor.pal" };
  const hass = storeHass({ count: 1, content_hash: "a", palettes_v2: [{ name: "A" }] }, [
    { count: 1, content_hash: "a", palettes_v2: [{ name: "A" }] },
    { count: 1, content_hash: "b", palettes_v2: [{ name: "B" }] },
  ]);
  const store = new CollectionStore("palettes");
  store.update(hass, config);
  const fetched = await store.fetch(hass, "sensor.pal", (items) => items[0].name === "B");
  assert.equal(fetched, true);
  assert.deepEqual(store.items(hass, config), [{ name: "B" }]);
  // Without content_hash, contents are told apart by their count.
  const plain = storeHass({ count: 2, palettes_v2: [{ name: "X" }, { name: "Y" }] });
  const counted = new CollectionStore("palettes");
  counted.update(plain, config);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(counted.lastHash, "count:2");
  assert.deepEqual(counted.items(plain, config).map((item) => item.name), ["X", "Y"]);
});

test("the store shows an edit at once and rolls back a refused one", async () => {
  const config = { palette_sensor: "sensor.pal" };
  const hass = storeHass({ count: 2, content_hash: "h", palettes_v2: [{ name: "A" }, { name: "B" }] });
  const store = new CollectionStore("palettes");
  store.update(hass, config);
  let fail;
  hass.callService = () => new Promise((_, reject) => (fail = reject));
  const errors = [];
  const saving = store.edit(hass, [{ name: "B" }], "remove_palette", { idx: 0 }, {
    onError: (error) => errors.push(error.message),
  });
  assert.deepEqual(store.items(hass, config), [{ name: "B" }]);
  await Promise.resolve();
  fail(new Error("refused"));
  assert.equal(await saving, false);
  assert.deepEqual(store.items(hass, config).map((item) => item.name), ["A", "B"]);
  assert.deepEqual(errors, ["refused"]);
});

test("the stores showing one collection share one request per content", async () => {
  const config = { palette_sensor: "sensor.pal" };
  let requests = 0;
  let answer = { count: 1, content_hash: "a", palettes_v2: [{ name: "A" }] };
  let state = { count: 1, content_hash: "a", palettes_v2: [] };
  const hass = () => ({
    connection: connection,
    states: { "sensor.pal": { state: "1", attributes: state } },
    callApi: async () => {
      requests += 1;
      return { attributes: answer };
    },
  });
  const connection = {};
  // Two cards and an editor on one page: one request, every store shows it.
  const stores = [1, 2, 3].map(() => new CollectionStore("palettes"));
  stores.forEach((store) => store.update(hass(), config));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 1);
  for (const store of stores) assert.deepEqual(store.items(hass(), config), [{ name: "A" }]);
  // A card added later takes the answer already there.
  const later = new CollectionStore("palettes");
  later.update(hass(), config);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 1);
  assert.deepEqual(later.items(hass(), config), [{ name: "A" }]);
  // New content: one new request for all of them.
  state = { count: 2, content_hash: "b", palettes_v2: [] };
  answer = { count: 2, content_hash: "b", palettes_v2: [{ name: "A" }, { name: "B" }] };
  [...stores, later].forEach((store) => store.update(hass(), config));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 2);
  for (const store of [...stores, later]) assert.equal(store.items(hass(), config).length, 2);
  // Another Home Assistant connection asks for itself.
  const other = { ...hass(), connection: {} };
  const elsewhere = new CollectionStore("palettes");
  elsewhere.update(other, config);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 3);
});

test("a shared request that never gets the announced content is asked again later", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const config = { palette_sensor: "sensor.pal" };
  let requests = 0;
  // The REST answer lags behind the state: still the old content.
  const hass = {
    connection: {},
    states: { "sensor.pal": { state: "1", attributes: { count: 1, content_hash: "new", palettes_v2: [] } } },
    callApi: async () => {
      requests += 1;
      return { attributes: { count: 1, content_hash: "old", palettes_v2: [{ name: "Old" }] } };
    },
  };
  const store = new CollectionStore("palettes");
  store.update(hass, config);
  for (let attempt = 0; attempt < 6; attempt++) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(200);
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests, 6);
  // Its last answer is shown, but not kept for the next store.
  assert.deepEqual(store.items(hass, config), [{ name: "Old" }]);
  const next = new CollectionStore("palettes");
  next.update(hass, config);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests, 7);
});

test("a collection sensor not found is not looked for on every state push", async (t) => {
  const { clearSensorLookups } = await import(
    "../custom_components/yeelight_cube/www/sensor-lookup.js"
  );
  clearSensorLookups();
  let now = 5_000_000;
  t.mock.method(Date, "now", () => now);
  const art = { "light.a": {}, "sensor.saved_drawings": { state: "0", attributes: { pixel_arts: [] } } };
  const store = new CollectionStore("pixel_arts");
  assert.equal(store.update({ states: { "light.a": {} } }, {}), false);
  // Within the retry delay a miss is not scanned for again (every entity,
  // on every push): the sensor added meanwhile is not seen yet.
  now += 5_000;
  assert.equal(store.update({ states: art }, {}), false);
  assert.equal(store.lastHash, undefined);
  // Another store is not throttled by this one's miss; once found, it is
  // the sensor of every store.
  assert.equal(new CollectionStore("pixel_arts").update({ states: art }, {}), true);
  assert.equal(store.update({ states: art }, {}), true);
  assert.equal(store.lastHash, "count:0");
  // Without the other store, after the delay.
  clearSensorLookups();
  const alone = new CollectionStore("pixel_arts");
  alone.update({ states: { "light.a": {} } }, {});
  assert.equal(alone.update({ states: art }, {}), false);
  now += 31_000;
  assert.equal(alone.update({ states: art }, {}), true);
});
