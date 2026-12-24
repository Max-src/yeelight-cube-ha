// Card events check (tests/card-events-browser.cjs): the Colors card's last
// color cannot be removed (its Remove is disabled and says why, in every
// layout), the hand layout's rows keep the count shown by the Size while a
// card is dragged, and the Palette card without its sensor says so.
const assert = require("node:assert/strict");

const LAYOUTS = ["compact", "chips", "tiles", "rows", "grid", "cards"];

module.exports = async (t) => {
  const { page } = t;
  const result = await page.evaluate(async (layouts) => {
    const tag = "yeelight-cube-color-list-editor-card";
    const saved = hass;
    const light = saved.states["light.a"];
    const lampWith = (colors) => ({
      ...saved,
      states: {
        ...saved.states,
        "light.last": { ...light, attributes: { ...light.attributes, text_colors: colors } },
      },
    });
    const removes = () =>
      [...card.shadowRoot.querySelectorAll("button[data-action=remove]")].map((node) => [
        node.disabled,
        node.title,
        node.getAttribute("aria-label"),
      ]);
    const shown = {};
    try {
      for (const layout of layouts) {
        hass = lampWith([[255, 0, 0]]);
        await mount(tag, { entity: "light.last", list_layout: layout, remove_button_style: "default" });
        let saves = 0;
        card.saveColors = () => saves++;
        const one = removes();
        card.shadowRoot.querySelector("button[data-action=remove]")?.click();
        card.hass = lampWith([[255, 0, 0], [0, 0, 255]]);
        await card.updateComplete;
        shown[layout] = { one, saves, two: removes().map(([disabled]) => disabled) };
      }
      // Hand rows: Size 30% shows 7 cards a row; a drag keeps 7.
      hass = lampWith(Array.from({ length: 9 }, (_, i) => [i * 20, 0, 0]));
      await mount(tag, { entity: "light.last", list_layout: "cards", preview_size: 30 });
      const rows = () =>
        [...card.shadowRoot.querySelectorAll(".cards-poker-container .poker-hand")].map(
          (row) => row.querySelectorAll(".card-wrapper").length,
        );
      const rendered = rows();
      const wrappers = [...card.shadowRoot.querySelectorAll(".card-wrapper")];
      card._placeInHand(wrappers[0], wrappers[8], true);
      const dragged = rows();
      card._listKey++;
      card.requestUpdate();
      await card.updateComplete;

      // The Palette card with no palettes sensor in Home Assistant.
      const { clearSensorLookups } = await import("/custom_components/yeelight_cube/www/sensor-lookup.js");
      clearSensorLookups();
      hass = {
        ...saved,
        states: Object.fromEntries(
          Object.entries(saved.states).filter(
            ([, state]) => !["palettes_v2", "palettes"].some((name) => name in (state.attributes || {})),
          ),
        ),
      };
      await mount("yeelight-cube-palette-card", { entity: "light.a" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await card.updateComplete;
      const notice = card.shadowRoot.querySelector(".yc-card-notice");
      const detail = notice?.querySelector(".yc-card-notice-detail")?.textContent.trim();
      const palette = [notice?.textContent.replace(detail, "").trim(), detail];
      return { shown, rendered, dragged, palette };
    } finally {
      hass = saved;
      const { clearSensorLookups } = await import("/custom_components/yeelight_cube/www/sensor-lookup.js");
      clearSensorLookups();
    }
  }, LAYOUTS);
  for (const layout of LAYOUTS) {
    const { one, saves, two } = result.shown[layout];
    assert.deepEqual(
      one,
      [[true, "At least one color is needed", "Remove color 1: at least one color is needed"]],
      `colors ${layout}: the last color's Remove is disabled and says why`,
    );
    assert.equal(saves, 0, `colors ${layout}: the last color stays`);
    assert.deepEqual(two, [false, false], `colors ${layout}: Remove works again with two colors`);
  }
  assert.deepEqual(result.rendered, [7, 2], "hand layout: Size 30% shows 7 cards a row");
  assert.deepEqual(result.dragged, [7, 2], "hand layout: a drag keeps the rows shown");
  assert.deepEqual(
    result.palette,
    ["Palette list not available", "The Yeelight Cube palettes sensor was not found."],
    "palette card: no sensor, a notice",
  );
};
