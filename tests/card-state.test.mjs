import { resolvePreviewAppearance } from "../custom_components/yeelight_cube/www/preview-appearance.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { endDraw } from "../custom_components/yeelight_cube/www/draw_card_events.js";
import { GradientPreviewStore } from "../custom_components/yeelight_cube/www/gradient-preview-store.js";
import { STREAM_RETRY_MS } from "../custom_components/yeelight_cube/www/stream-frames.js";
import {
  CALL_TIMEOUT_MS,
  CardCommandController,
  SUPERSEDED,
} from "../custom_components/yeelight_cube/www/card-command-controller.js";
import { CollectionState } from "../custom_components/yeelight_cube/www/collection-state.js";
import { createPendingMap } from "../custom_components/yeelight_cube/www/pending-value.js";
import { CollectionStore } from "../custom_components/yeelight_cube/www/user-collections.js";
import { YeelightCardMixin } from "../custom_components/yeelight_cube/www/card-base.js";
import { normalizeCardOptions } from "../custom_components/yeelight_cube/www/card-config.js";

// Fake cards built from object literals get the shared card-base helpers.
const CardBase = YeelightCardMixin(class { connectedCallback() {} });
const asCard = (fake) => Object.setPrototypeOf(fake, CardBase.prototype);
import { AngleCommandController } from "../custom_components/yeelight_cube/www/angle-wheel-utils.js";
import { notifyUnreported } from "../custom_components/yeelight_cube/www/notify-utils.js";

test("angle commands coalesce unsent values and preserve target snapshots", async () => {
  const calls = [],
    applied = [];
  let finish;
  const hass = {
    callService(domain, service, data) {
      calls.push(data);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  const angles = new AngleCommandController((angle) => applied.push(angle));
  const config = { target_entities: ["light.a"] };
  angles.schedule(hass, config, -10);
  config.target_entities[0] = "light.b";
  const running = angles.flush();
  assert.deepEqual(calls[0], { entity_id: "light.a", angle: 350 });
  angles.schedule(hass, config, 20, true);
  angles.schedule(hass, config, 30, true);
  finish();
  for (let tick = 0; tick < 10; tick++) await Promise.resolve(); // the call goes through withCallTimeout
  assert.deepEqual(calls[1], { entity_id: "light.b", angle: 30 });
  assert.equal(calls.length, 2);
  angles.reset();
  finish();
  await running;
  assert.deepEqual(applied, [350]);
  angles.schedule(hass, config, 40);
  angles.reset();
  await angles.flush();
  assert.equal(calls.length, 2);
  assert.equal(angles.schedule(hass, config, Infinity), false);
});

test("an angle call Home Assistant never answers does not drop later angles", async () => {
  const calls = [],
    errors = [];
  const hass = {
    callService(domain, service, data) {
      calls.push(data);
      // The first call is never answered, the next ones are.
      return calls.length === 1 ? new Promise(() => {}) : Promise.resolve();
    },
  };
  const angles = new AngleCommandController(
    () => {},
    (error) => errors.push(error),
    10,
  );
  const config = { target_entities: ["light.a"] };
  angles.schedule(hass, config, 10, true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(errors.length, 1, "the unanswered call is reported");
  angles.schedule(hass, config, 20, true);
  for (let tick = 0; tick < 5; tick++) await Promise.resolve();
  assert.deepEqual(calls[1], { entity_id: "light.a", angle: 20 });
});

test("collection reconciliation requires content confirmation and isolates rollbacks", (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let expired = 0;
  const collection = new CollectionState(5000, { onExpire: () => expired++ });
  const original = [{ name: "A" }, { name: "B" }];
  const first = collection.record(original.toReversed());
  assert.deepEqual(collection.observe(original, 2), original.toReversed());
  const second = collection.record([{ name: "B" }]);
  assert.equal(collection.rollback(first), false);
  assert.deepEqual(collection.observe([{ name: "A" }], 1), [{ name: "B" }]);
  // A partial list (count says 2) never confirms it.
  assert.deepEqual(collection.observe([{ name: "B" }], 2), [{ name: "B" }]);
  collection.observe([{ name: "B" }], 1);
  assert.equal(collection.pending, null);
  assert.equal(collection.rollback(second), false);
  // Never confirmed: dropped after the grace period, and the owner told.
  collection.record(original);
  context.mock.timers.tick(5001);
  assert.equal(expired, 1);
  assert.equal(collection.pending, null);
  assert.deepEqual(collection.observe([], 0), []);
});

test("Palette rename completion never mutates an HA item at a stale index", async () => {
  let finish;
  const palettes = [
    { name: "A", colors: [[1, 2, 3]] },
    { name: "B", colors: [[4, 5, 6]] },
  ];
  const card = {
    config: { palette_sensor: "sensor.palette" },
    _hass: {
      states: { "sensor.palette": { attributes: { palettes_v2: palettes } } },
      callService: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
    _store: new CollectionStore("palettes"),
    _notifyUnreported() {},
    _paletteItems: cardMethod("yeelight-cube-palette-card", "_paletteItems"),
    _mutatePalettes: cardMethod("yeelight-cube-palette-card", "_mutatePalettes"),
  };
  const rename = cardMethod("yeelight-cube-palette-card", "_renamePalette");
  const result = rename.call(card, 0, "Renamed A");
  await Promise.resolve();
  palettes.reverse();
  finish();
  assert.equal(await result, true);
  assert.deepEqual(
    palettes.map((item) => item.name),
    ["B", "A"],
  );
  assert.deepEqual(
    card._store.pending.pending.items.map((item) => item.name),
    ["Renamed A", "B"],
  );
});

test("color-save failures roll back only their own pending edit", async (context) => {
  context.mock.method(console, "error", () => {});
  const pending = createPendingMap();
  const commit = cardMethod(
    "yeelight-cube-color-list-editor-card",
    "_commitColors",
    { PENDING_COLORS: pending, CardCommandController, notifyUnreported },
  );
  let fail;
  const notices = [];
  const card = {
    _hass: {
      callService: () =>
        new Promise((resolve, reject) => {
          fail = reject;
        }),
    },
    _commands: new CardCommandController(),
    render() {},
    dispatchEvent(event) {
      notices.push(event);
    },
  };
  const older = [[1, 2, 3]];
  const newer = [[4, 5, 6]];
  pending.set("light.a", older);
  const first = commit.call(card, "light.a", older, { entity: "light.a" });
  await Promise.resolve();
  pending.set("light.a", newer);
  fail(Error("offline"));
  assert.equal(await first, false);
  assert.equal(pending.value("light.a"), newer);
  assert.equal(notices.length, 0);
  const second = commit.call(card, "light.a", newer, { entity: "light.a" });
  await Promise.resolve();
  fail(Error("offline again"));
  assert.equal(await second, false);
  assert.equal(pending.value("light.a"), null);
  assert.equal(notices[0].detail.message, "offline again");
  // A failed service call (Home Assistant's own error, a plain object): its
  // toast was shown already, no second one.
  pending.set("light.a", newer);
  const third = commit.call(card, "light.a", newer, { entity: "light.a" });
  await Promise.resolve();
  fail({ code: "home_assistant_error", message: "Lamp offline" });
  assert.equal(await third, false);
  assert.equal(pending.value("light.a"), null);
  assert.equal(notices.length, 1);
});

// A connection whose text_previews subscriptions are driven by hand.
function previewConnection() {
  const connection = { subscriptions: [], unsubscribed: 0, refreshes: [] };
  connection.subscribeMessage = (callback, message) => {
    const subscription = { callback, message, release: null };
    connection.subscriptions.push(subscription);
    return new Promise((resolve) => {
      subscription.release = () => resolve(() => connection.unsubscribed++);
      subscription.release();
    });
  };
  connection.sendMessagePromise = (message) => {
    connection.refreshes.push(message.entity_id);
    return new Promise((resolve) => (connection.finish = resolve));
  };
  return connection;
}

const tiles = (red) => ({
  text_previews: {
    entity_id: "light.a",
    rows: 5,
    cols: 1,
    previews: { normal: Buffer.from([red, 0, 0]).toString("base64") },
    font_previews: {},
  },
});

test("Gradient shares one subscription and request per lamp and notifies every subscriber, isolating entities", async () => {
  const connection = previewConnection();
  const store = new GradientPreviewStore(connection);
  const updates = [0, 0, 0];
  const remove = updates.map((_, index) =>
    store.subscribe(index === 2 ? "light.b" : "light.a", () => updates[index]++),
  );
  assert.deepEqual(
    connection.subscriptions.map((subscription) => subscription.message.entity_id),
    ["light.a", "light.b"],
    "one subscription per lamp",
  );
  await Promise.resolve();
  const first = store.request({ connection }, "light.a");
  const second = store.request({ connection }, "light.a");
  assert.equal(first, second);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(connection.refreshes, ["light.a"]);
  const lampA = connection.subscriptions[0].callback;
  lampA(tiles(255));
  lampA(tiles(255));
  assert.deepEqual(updates, [1, 1, 0]);
  lampA(tiles(0));
  assert.deepEqual(updates, [2, 2, 0]);
  assert.deepEqual(store.cache("light.a").data.previews, { normal: [[0, 0, 0]] });
  connection.finish();
  await first;
  remove.forEach((unsubscribe) => unsubscribe());
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(connection.unsubscribed, 2);
});

test("Gradient asks for what its cards show, and again when that changes", async () => {
  const connection = previewConnection();
  const store = new GradientPreviewStore(connection);
  const modesOnly = store.subscribe("light.a", () => {}, { modes: true, fonts: false });
  assert.deepEqual(connection.subscriptions.at(-1).message, {
    type: "yeelight_cube/text_previews", entity_id: "light.a", modes: true, fonts: false,
  });
  const fonts = store.subscribe("light.a", () => {}, { modes: false, fonts: true });
  assert.deepEqual(
    [connection.subscriptions.length, connection.subscriptions.at(-1).message.fonts],
    [2, true],
    "a card showing the fonts too: asked for both",
  );
  const same = store.subscribe("light.a", () => {}, { modes: true, fonts: true });
  assert.equal(connection.subscriptions.length, 2, "nothing more to ask for: kept");
  fonts();
  same();
  assert.equal(connection.subscriptions.at(-1).message.fonts, false, "back to the modes only");
  modesOnly();
});

test("Gradient releases subscriptions that resolve after the last view disconnects", async () => {
  let resolve,
    released = 0;
  const store = new GradientPreviewStore({
    subscribeMessage: () =>
      new Promise((done) => {
        resolve = done;
      }),
  });
  const remove = store.subscribe("light.a", () => assert.fail("disconnected view"));
  remove();
  resolve(() => released++);
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(released, 1);
});

test("Gradient tries a failed subscription again, never an unknown command", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  let error = { code: "not_found" };
  const store = new GradientPreviewStore({
    subscribeMessage: () => {
      attempts++;
      return Promise.reject(error);
    },
  });
  const remove = store.subscribe("light.a", () => {});
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(attempts, 1);
  error = { code: "unknown_command" };
  t.mock.timers.tick(STREAM_RETRY_MS);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(attempts, 2, "tried again after the delay");
  t.mock.timers.tick(STREAM_RETRY_MS * 3);
  assert.equal(attempts, 2, "an older integration: never again");
  remove();
});

import { lampActionConfig } from "../custom_components/yeelight_cube/www/mode-controls-controller.js";
import { previewOnly } from "../custom_components/yeelight_cube/www/offline-preview-state.js";

function cardMethod(file, name, scope = {}, setter = false) {
  const source = readFileSync(
    new URL(
      `../custom_components/yeelight_cube/www/${file}.js`,
      import.meta.url,
    ),
    "utf8",
  );
  const match = source.match(
    new RegExp(
      `  ${setter ? "set " : "(async )?"}${name}\\(([^)]*)\\) \\{([\\s\\S]*?)\\n  \\}`,
    ),
  );
  assert.ok(match, `${file}.${name} exists`);
  const object = new Function(...Object.keys(scope), `return ({${match[0]}})`)(
    ...Object.values(scope),
  );
  return setter
    ? Object.getOwnPropertyDescriptor(object, name).set
    : object[name];
}

test("Draw shows only its pending edit and accepts unrelated HA updates", () => {
  const frames = [];
  // The card's hooks behind the shared setter (card-base set hass).
  const hooks = {
    _hassReceived: cardMethod("yeelight-cube-draw-card", "_hassReceived"),
    _hassUpdated: cardMethod("yeelight-cube-draw-card", "_hassUpdated", {
      requestAnimationFrame: (callback) => frames.push(callback),
    }),
  };
  const original = [{ name: "A" }, { name: "B" }];
  const pending = original.toReversed();
  const makeHass = (arts, state) => ({
    states: {
      "sensor.art": {
        attributes: { pixel_arts: arts, count: 2, content_hash: "old" },
      },
      "light.a": { state, attributes: {} },
    },
  });
  const renders = [];
  const card = asCard({
    config: { pixelart_sensor: "sensor.art", palette_sensor: "sensor.palette" },
    entity: "light.a",
    _pixelArtStore: new CollectionStore("pixel_arts"),
    _schedulePixelArtRender: () => renders.push("pixel arts"),
    _loadBuiltinPixelArts: () => {}, // the official ones: not this test's
    _pixelArts: cardMethod("yeelight-cube-draw-card", "_pixelArts"),
    _hassInputs: cardMethod("yeelight-cube-draw-card", "_hassInputs", { previewOnly }),
    _lampColorsKey: () => "",
    ...hooks,
  });
  const set = (hass) => {
    card.hass = hass;
  };
  set(makeHass(original, "off"));
  card._pixelArtStore.pending.record(pending);
  const incoming = makeHass(original, "on");
  set(incoming);
  // HA's state is taken as it is (never copied), the edit shown on top.
  assert.equal(card._hass, incoming);
  assert.equal(card._hass.states["light.a"].state, "on");
  assert.deepEqual(card._pixelArts(), pending);
  assert.deepEqual(incoming.states["sensor.art"].attributes.pixel_arts, original);
  // The backend confirms the edit: HA's array is shown again.
  set(makeHass(pending, "off"));
  assert.equal(card._pixelArtStore.pending.pending, null);
  assert.deepEqual(card._pixelArts(), pending);
  assert.equal(card._hass.states["light.a"].state, "off");
  assert.ok(renders.length >= 2);
});

test("lamp adjustment timers and stale failures cannot cross configuration contexts", async () => {
  const timers = new Map();
  let serial = 0;
  const scope = {
    resolvePreviewAppearance,
    lampActionConfig,
    normalizeCardOptions,
    setTimeout(callback) {
      timers.set(++serial, callback);
      return serial;
    },
    clearTimeout(timer) {
      timers.delete(timer);
    },
    EFFECT_NAMES: ["contrast"],
    EFFECT_ATTR_MAP: { contrast: "preview_contrast" },
    EFFECT_DEFAULTS: { contrast: 100 },
  };
  const change = cardMethod(
    "lamp-preview-adjustments",
    "handleEffectChange",
    scope,
  );
  const configure = cardMethod(
    "yeelight-cube-lamp-preview-card",
    "setConfig",
    scope,
  );
  const calls = [];
  let reject;
  let refreshes = 0;
  const card = asCard({
    shadowRoot: {},
    _pendingEffects: createPendingMap(),
    _effectValue: cardMethod("lamp-preview-adjustments", "_effectValue", scope),
    _sentEffects: cardMethod("lamp-preview-adjustments", "_sentEffects", scope),
    _actionCommands: { reset() {} },
    _commands: new CardCommandController(),
    _actions: { configure() {} },
    _modules: { clear() {} },
    _hass: {
      states: { "light.a": { attributes: {} }, "light.b": { attributes: {} } },
      callService(...args) {
        calls.push(args);
        return new Promise((resolve, fail) => {
          reject = fail;
        });
      },
    },
    // Each configuration shows itself once; a stale failure never does.
    _refresh() {
      refreshes++;
    },
    requestUpdate() {},
  });
  configure.call(card, { entity: "light.a" });
  await change.call(card, "contrast", { target: { value: "75" } });
  const obsolete = timers.get(card._effectDebounceTimer);
  configure.call(card, { entity: "light.b" });
  assert.equal(timers.size, 0);
  await obsolete();
  assert.equal(calls.length, 0);
  assert.equal(card._pendingEffects.size, 0);
  await change.call(card, "contrast", { target: { value: "80" } });
  const running = timers.get(card._effectDebounceTimer)();
  await new Promise((resolve) => setImmediate(resolve)); // sent from the queue
  assert.equal(calls[0][2].entity_id, "light.b");
  configure.call(card, { entity: "light.a" });
  card._pendingEffects.hold("contrast", 90);
  reject(Error("offline"));
  await running;
  assert.equal(card._pendingEffects.value("contrast"), 90);
  assert.equal(refreshes, 3);
});

test("a failed adjustment request puts back every slider waiting on it", async () => {
  const timers = [];
  const scope = {
    setTimeout(callback) {
      timers.push(callback);
      return timers.length;
    },
    clearTimeout() {},
    EFFECT_NAMES: ["tint_hue", "tint_strength", "contrast"],
    EFFECT_ATTR_MAP: { tint_hue: "preview_tint_hue", tint_strength: "preview_tint_strength", contrast: "preview_contrast" },
    EFFECT_DEFAULTS: { tint_hue: 0, tint_strength: 0, contrast: 100 },
  };
  const change = cardMethod("lamp-preview-adjustments", "handleEffectChange", scope);
  let refreshes = 0;
  const card = asCard({
    config: { entity: "light.a" },
    _pendingEffects: createPendingMap(),
    _effectValue: cardMethod("lamp-preview-adjustments", "_effectValue", scope),
    _sentEffects: cardMethod("lamp-preview-adjustments", "_sentEffects", scope),
    _commands: {
      async call() {
        // A slider moved while the request is out keeps its own value.
        card._pendingEffects.hold("contrast", 80);
        throw Error("offline");
      },
    },
    _hass: { states: { "light.a": { attributes: { preview_tint_strength: 0, preview_contrast: 100 } } } },
    _refresh() {
      refreshes++;
    },
    requestUpdate() {},
  });
  // Tint Hue moved: Tint Strength is set to 50 with it.
  await change.call(card, "tint_hue", { target: { value: "120" } });
  assert.equal(card._pendingEffects.value("tint_strength"), 50);
  card._pendingEffects.hold("contrast", 90);
  const original = console.error;
  console.error = () => {};
  try {
    await timers.at(-1)();
  } finally {
    console.error = original;
  }
  // Both sliders of the failed request show the lamp's values again.
  assert.equal(card._pendingEffects.value("tint_hue"), null);
  assert.equal(card._pendingEffects.value("tint_strength"), null);
  assert.equal(card._pendingEffects.value("contrast"), 80);
  assert.equal(refreshes, 1);
});

test("collection commands serialize snapshots and cancel dependent work after failure", async () => {
  const collection = new CollectionState();
  const calls = [];
  let fail;
  const hass = {
    callService(domain, service, data) {
      calls.push({ service, data });
      return new Promise((resolve, reject) => {
        fail = reject;
      });
    },
  };
  const data = { idx: 1 };
  const first = collection.execute(hass, "remove_palette", data);
  const second = collection.execute(hass, "rename_palette", {
    idx: 1,
    name: "B",
  });
  data.idx = 3;
  await Promise.resolve();
  assert.equal(calls[0].data.idx, 1);
  fail(Error("offline"));
  await assert.rejects(first, /offline/);
  assert.equal(await second, false);
  assert.equal(calls.length, 1);
  const third = collection.execute(
    { callService: async () => {} },
    "remove_palette",
    { idx: 0 },
  );
  assert.equal(await third, true);
});

test("a collection call never answered fails after the call timeout, freeing the queue", async (context) => {
  context.mock.method(console, "warn", () => {});
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const collection = new CollectionState();
  const calls = [];
  const hass = {
    callService(domain, service) {
      calls.push(service);
      // The first one is never answered.
      return service === "remove_palette" ? new Promise(() => {}) : Promise.resolve();
    },
  };
  const stuck = collection.execute(hass, "remove_palette", { idx: 0 });
  await Promise.resolve();
  context.mock.timers.tick(CALL_TIMEOUT_MS);
  await assert.rejects(stuck, /no answer from Home Assistant/);
  // The next edit goes out (after a failure the collection context moves on,
  // so it starts a fresh one).
  assert.equal(await collection.execute(hass, "rename_palette", { idx: 0, name: "B" }), true);
  assert.deepEqual(calls, ["remove_palette", "rename_palette"]);
});

test("a collection fetch completed after reconfiguration is dropped", async () => {
  let finish;
  const hass = {
    callApi: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  };
  const store = new CollectionStore("pixel_arts", {
    onChange: () => assert.fail("stale fetch rendered"),
  });
  const result = store.fetch(hass, "sensor.old");
  store.reset();
  finish({ attributes: { pixel_arts: [{ name: "Old" }] } });
  assert.equal(await result, false);
  assert.equal(store.fresh, null);
});

test("card commands keep lamp and non-lamp calls in order, and report failures", async () => {
  const sent = [];
  const pending = [];
  const hass = {
    callService(domain, service, data) {
      sent.push([domain, service, data]);
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
  };
  const commands = new CardCommandController();
  const config = { entity: "light.a" };
  const lamp = commands.request(hass, config, "apply_pixel_art", { idx: 1 });
  const refresh = commands.call(hass, "homeassistant", "update_entity", {
    entity_id: "sensor.art",
  });
  await new Promise((resolve) => setImmediate(resolve));
  // The refresh waits for the lamp command it follows.
  assert.deepEqual(sent, [
    ["yeelight_cube", "apply_pixel_art", { idx: 1, entity_id: "light.a" }],
  ]);
  pending.shift().resolve();
  assert.equal(await lamp, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent[1], [
    "homeassistant",
    "update_entity",
    { entity_id: "sensor.art" },
  ]);
  pending.shift().reject({ code: "x", message: "offline" });
  await assert.rejects(refresh, { message: "offline" });
  assert.equal(commands.error, "offline");
  // execute reports the same failure as false instead of rejecting.
  const quiet = commands.execute(hass, config, "set_mode", {});
  await new Promise((resolve) => setImmediate(resolve));
  pending.shift().reject(Error("refused"));
  assert.equal(await quiet, false);
  // A call queued before a reconfiguration is never sent.
  const blocker = commands.request(hass, config, "a");
  await new Promise((resolve) => setImmediate(resolve)); // "a" is in flight
  const dropped = commands.call(hass, "homeassistant", "update_entity", {});
  commands.reset();
  pending.shift().resolve();
  assert.equal(await blocker, false);
  assert.equal(await dropped, false);
  assert.equal(sent.at(-1)[1], "a");
  // No lamp configured: nothing is sent.
  assert.equal(await commands.request(hass, {}, "set_mode"), false);
});

test("a sensor refreshed after a saved change fails quietly", async (context) => {
  const warned = context.mock.method(console, "warn", () => {});
  const sent = [];
  let failure = null;
  const hass = {
    async callService(...args) {
      sent.push(args);
      if (failure) throw failure;
    },
  };
  const commands = new CardCommandController();
  assert.equal(await commands.refreshSensor(hass, "sensor.art"), true);
  // The last argument: Home Assistant shows no toast.
  const refresh = [
    "homeassistant",
    "update_entity",
    { entity_id: "sensor.art" },
    undefined,
    false,
  ];
  assert.deepEqual(sent, [refresh]);
  failure = { code: "x", message: "no such sensor" };
  assert.equal(await commands.refreshSensor(hass, "sensor.art"), false);
  assert.equal(commands.error, "", "not the change's error");
  assert.equal(warned.mock.callCount(), 1);
  assert.equal(await commands.refreshSensor(hass, undefined), false);
  assert.equal(sent.length, 2, "no sensor: nothing is sent");
});

test("a refused lamp-preview reset drops the defaults it showed", async (context) => {
  context.mock.method(console, "error", () => {});
  const sendReset = cardMethod("lamp-preview-adjustments", "_sendReset");
  let fail;
  let refreshed = 0;
  const pending = createPendingMap();
  pending.hold("contrast", 100);
  pending.hold("saturation", 100);
  const card = asCard({
    config: { entity: "light.a" },
    _effectContext: 1,
    _pendingEffects: pending,
    _hass: {
      callService: () =>
        new Promise((resolve, reject) => {
          fail = reject;
        }),
    },
    _commands: new CardCommandController(),
    _refresh() {
      refreshed++;
    },
  });
  const result = sendReset.call(
    card,
    { contrast: 100, saturation: 100 },
    { contrast: 100, saturation: 100 },
  );
  await new Promise((resolve) => setImmediate(resolve));
  pending.hold("saturation", 40); // moved while the reset was pending
  fail(Error("offline"));
  assert.equal(await result, false);
  assert.deepEqual(pending.keys(), ["saturation"]);
  assert.equal(pending.value("saturation"), 40);
  assert.equal(refreshed, 1);
});

test("queued slider commits only send the latest value while one is in flight", async () => {
  const sent = [];
  let release;
  const hass = {
    callService(domain, service, data) {
      sent.push(data.brightness);
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  };
  const commands = new CardCommandController();
  const commit = (brightness) =>
    commands.call(hass, "light", "turn_on", { brightness }, {
      coalesce: "brightness",
    });
  const results = [commit(10)];
  await new Promise((resolve) => setImmediate(resolve)); // 10 is in flight
  results.push(commit(20), commit(30), commit(40));
  release(); // 20 and 30 were replaced by 40 while they waited
  await new Promise((resolve) => setImmediate(resolve));
  release();
  assert.deepEqual(await Promise.all(results), [
    true,
    SUPERSEDED,
    SUPERSEDED,
    true,
  ]);
  assert.deepEqual(sent, [10, 40]);
});

test("an emptied target list falls back to the single entity", async () => {
  const { getTargetEntities } = await import(
    "../custom_components/yeelight_cube/www/service-call-utils.js"
  );
  assert.deepEqual(
    getTargetEntities({ entity: "light.a", target_entities: [] }),
    ["light.a"],
  );
  assert.deepEqual(
    getTargetEntities({ entity: "light.a", target_entities: ["light.b", ""] }),
    ["light.b"],
  );
  assert.deepEqual(getTargetEntities({ entity: "light.a" }), ["light.a"]);
  assert.deepEqual(getTargetEntities({}), []);
  assert.deepEqual(getTargetEntities(), []);
});

test("an unanswered call stops holding the queue after the timeout", async (context) => {
  const warnings = [];
  context.mock.method(console, "warn", (message) => warnings.push(message));
  const sent = [];
  const hass = {
    callService: (domain, service) => {
      sent.push(service);
      // update_entity never answers; everything else answers at once
      return service === "update_entity" ? new Promise(() => {}) : Promise.resolve();
    },
  };
  const commands = new CardCommandController(() => {}, undefined, 30);
  const config = { entity: "light.a" };
  const stuck = commands.call(hass, "homeassistant", "update_entity", { entity_id: "light.a" });
  const next = commands.request(hass, config, "apply_custom_pixels", { pixels: [] });
  await assert.rejects(stuck, /homeassistant\.update_entity: no answer/);
  assert.equal(await next, true);
  assert.deepEqual(sent, ["update_entity", "apply_custom_pixels"]);
  assert.match(warnings[0], /homeassistant\.update_entity got no answer/);
  assert.equal(commands.busy, false);
});

test("Draw left mid-stroke: the stroke ends, its repaint and the drawing are not lost", () => {
  const source = readFileSync(
    new URL("../custom_components/yeelight_cube/www/yeelight-cube-draw-card.js", import.meta.url),
    "utf8",
  );
  const match = source.match(/  disconnectedCallback\(\) \{[\s\S]*?\n  \}/);
  assert.ok(match, "disconnectedCallback exists");
  const flushed = [],
    cancelled = [];
  const object = new Function(
    "StorageUtils",
    "cancelAnimationFrame",
    "endDraw",
    `return ({${match[0]}})`,
  )({ flushMatrix: () => flushed.push(1) }, (id) => cancelled.push(id), endDraw);
  Object.setPrototypeOf(object, { disconnectedCallback() {} });
  let updates = 0;
  const card = Object.assign(Object.create(object), {
    _pixelArtStore: { reset() {} },
    _commands: new CardCommandController(),
    _pendingDrawUpdate: 7,
    _drawingActive: true,
    isDrawing: true,
    requestUpdate: () => updates++,
  });
  const context = card._commands.context;
  card.disconnectedCallback();
  assert.deepEqual(cancelled, [7]);
  assert.equal(card._pendingDrawUpdate, null);
  assert.equal(updates, 1, "the last pixels still render");
  assert.equal(card._drawingActive, false);
  assert.equal(card.isDrawing, false);
  assert.deepEqual(flushed, [1]);
  assert.equal(card._commands.context, context + 1);
});
