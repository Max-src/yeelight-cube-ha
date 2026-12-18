// Card events check (tests/card-events-browser.cjs): the Wheel and the Album
// draw full previews only near their centred item (preview-window.js); the
// others are placeholders that move nothing: every item is still there,
// with its data-mode, a wheel item keeps its height, and a step draws the
// item it reaches.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page } = t;
  const result = await page.evaluate(async () => {
    const saved = hass;
    const arts = Array.from({ length: 60 }, (_, index) => ({
      name: `Art ${index}`,
      pixels: [{ position: index % 100, color: [255, 0, 0] }],
    }));
    hass = {
      ...saved,
      states: {
        ...saved.states,
        "sensor.pixel": { state: String(arts.length), attributes: { count: arts.length, pixel_arts: arts } },
      },
    };
    const settle = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
    const show = async (style) => {
      await mount("yeelight-cube-draw-card", {
        entity: "light.a",
        pixelart_sensor: "sensor.pixel",
        style_selector_style: style,
        show_matrix_section: false,
      });
      await settle();
      return card.shadowRoot.querySelector("yc-collection-gallery");
    };
    const out = {};

    let gallery = await show("preview-wheel");
    const wheelItems = () => [...gallery.querySelectorAll(".wheel-item[data-mode]")];
    const wheelState = () => {
      const items = wheelItems();
      const centre = items.findIndex((item) => item.dataset.wheelCentered === "true");
      const full = items
        .map((item, index) => (item.querySelector(".gallery-matrix-preview") ? index : null))
        .filter((index) => index !== null);
      return {
        count: items.length,
        centre,
        full,
        placeholders: gallery.querySelectorAll(".wheel-item .gallery-preview-placeholder").length,
        heights: new Set(items.map((item) => item.offsetHeight)).size,
        centrePainted: !!items[centre]?.querySelector(".gallery-matrix-preview > div"),
      };
    };
    out.wheel = wheelState();
    gallery.querySelector('.wheel-nav-buttons [data-wheel-nav="down"]').click();
    for (let step = 0; step < 9; step++)
      gallery.querySelector('.wheel-nav-buttons [data-wheel-nav="down"]').click();
    await gallery.querySelector("yc-wheel").updateComplete;
    out.wheelMoved = wheelState();

    gallery = await show("preview-album");
    const albumState = () => {
      const items = [...gallery.querySelectorAll(".collection-album-item")];
      const centre = items.findIndex((item) => item.classList.contains("active"));
      return {
        count: items.length,
        entries: gallery.querySelectorAll(".collection-album-entry[data-mode]").length,
        centre,
        full: items
          .map((item, index) => (item.querySelector(".gallery-matrix-preview") ? index : null))
          .filter((index) => index !== null),
        centrePainted: !!items[centre]?.querySelector(".gallery-matrix-preview > div"),
      };
    };
    out.album = albumState();
    for (let step = 0; step < 10; step++) gallery.querySelector(".album-nav-next").click();
    await gallery.querySelector("yc-album").updateComplete;
    out.albumMoved = albumState();
    hass = saved;
    return out;
  });

  const near = (state, radius) =>
    state.full.every((index) => Math.abs(index - state.centre) <= radius) &&
    state.full.includes(state.centre);
  for (const key of ["wheel", "wheelMoved"]) {
    const state = result[key];
    assert.ok(state.count >= 60, `${key}: every item is there (${state.count})`);
    assert.ok(state.full.length > 1 && state.full.length < 20, `${key}: previews near the centre only (${state.full})`);
    assert.ok(near(state, 10), `${key}: previews around the centred item (${state.centre}: ${state.full})`);
    assert.equal(state.placeholders, state.count - state.full.length, `${key}: placeholders elsewhere`);
    assert.equal(state.heights, 1, `${key}: every item keeps its height`);
    assert.ok(state.centrePainted, `${key}: the centred item's preview is drawn`);
  }
  assert.equal(result.wheelMoved.centre, result.wheel.centre + 10, "wheel: ten steps down");
  for (const key of ["album", "albumMoved"]) {
    const state = result[key];
    assert.ok(state.count >= 60, `${key}: every card is there`);
    assert.equal(state.entries, state.count, `${key}: every card keeps its entry`);
    assert.ok(near(state, 4), `${key}: previews within 4 cards of the centre (${state.centre}: ${state.full})`);
    assert.ok(state.full.length <= 9, `${key}: ${state.full.length} previews`);
    assert.ok(state.centrePainted, `${key}: the centred card's preview is drawn`);
  }
  assert.equal(result.albumMoved.centre, result.album.centre + 10, "album: ten cards on");
  console.log(
    "PASS Wheel and Album draw previews near the centred item only; placeholders keep every item and its size",
  );
};
