// Card events check (tests/card-events-browser.cjs): the Text card's tiles
// (each color mode's and font's preview) follow a scrolling text, as the Lamp
// preview card's picture does: the card subscribes to the lamp's scroll steps
// (yeelight_cube/text_previews, gradient-preview-store.js), and each step's
// tiles are painted in place; no card left, no subscription.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page, gradient } = t;
  const result = await page.evaluate(async (tag) => {
    const saved = hass;
    const light = hass.states["light.a"];
    const steps = [];
    let unsubscribed = 0;
    // A frame of 100 pixels, every one `rgb`, as the integration sends it.
    const frame = (rgb) => btoa(String.fromCharCode(...Array.from({ length: 100 }, () => rgb).flat()));
    const step = (rgb) => ({
      text_previews: {
        entity_id: "light.a", rows: 5, cols: 20, text: "IIIIIIIIIIIIIII", angle: 0, brightness: 255, full_panel: false,
        previews: { "Solid Color": frame(rgb), "Column Gradient": frame(rgb) },
        font_previews: { basic: frame(rgb), native: frame(rgb) },
      },
    });
    hass = {
      ...saved,
      // A connection of its own: the store is one per connection.
      connection: {
        subscribeEvents: async () => () => {},
        subscribeMessage(callback, message) {
          steps.push({ callback, message });
          return Promise.resolve(() => unsubscribed++);
        },
      },
      states: {
        ...saved.states,
        "light.a": {
          ...light,
          attributes: {
            ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic",
            custom_text: "IIIIIIIIIIIIIII", scroll_enabled: true, scroll_style: "loop",
          },
        },
        "sensor.font_characters": {
          state: "ok",
          attributes: { font_maps: { basic: { I: [0, 20, 40, 60, 80] }, native: { I: [0, 20, 40, 60, 80] } }, font_metrics: {} },
        },
      },
    };
    await mount(tag, { entity: "light.a", style_selector_style: "preview-grid" });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    await settle();
    const root = card.shadowRoot;
    const tile = (gallery, name) =>
      root.querySelector(`yc-collection-gallery.${gallery}`)?.items?.find((item) => item.dataMode === name)?.colorData?.[0] ?? null;
    // The fonts' tiles (in the grouping's other tab): the items the card paints.
    const fontTile = (name) => card._fontItems().find((item) => item.dataMode === name)?.colorData?.[0] ?? null;
    const out = { subscribed: steps.map((sub) => sub.message) };
    for (const rgb of [[255, 0, 0], [0, 0, 255]]) {
      steps[0].callback(step(rgb));
      await settle();
      out[rgb.join(",")] = { mode: tile("mode-gallery", "Column Gradient"), font: fontTile("basic") };
    }
    card.remove();
    await settle();
    out.unsubscribed = unsubscribed;
    hass = saved;
    return out;
  }, gradient);

  assert.deepEqual(result.subscribed, [{ type: "yeelight_cube/text_previews", entity_id: "light.a", modes: true, fonts: true }], "the card follows the lamp's scroll steps (its modes and fonts)");
  assert.deepEqual(result["255,0,0"], { mode: [255, 0, 0], font: [255, 0, 0] }, "a step: the mode and font tiles show it");
  assert.deepEqual(result["0,0,255"], { mode: [0, 0, 255], font: [0, 0, 255] }, "the next step: they move with it");
  assert.equal(result.unsubscribed, 1, "the card removed: no more steps");
  console.log("PASS Text card tiles follow a scrolling text: each scroll step's mode and font tiles painted in place; unsubscribed with the card");
};
