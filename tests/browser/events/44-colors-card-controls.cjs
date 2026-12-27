// Card events check (tests/card-events-browser.cjs): the Colors card's
// controls. No control holds another in any layout (a color's own control is
// beside its Remove and hex code), a click and a keyboard outline work on the
// whole row or swatch; without the color picker nothing says "Click to change
// color"; Add stops at the most colors a text takes, as in the Text card; a
// palette Home Assistant never confirmed saving says so. The galleries' up
// and down arrows go to the row above or below.
const assert = require("node:assert/strict");

const LAYOUTS = ["compact", "chips", "tiles", "rows", "grid", "cards"];

module.exports = async (t) => {
  const { page, gradient } = t;
  await page.evaluate(() => {
    window.savedHass = hass;
    let lamps = 0;
    // A lamp of its own each time: the colors just set on one stay shown a moment.
    window.mountColors = async (count, config) => {
      const light = savedHass.states["light.a"];
      window.colorsLamp = `light.controls_${++lamps}`;
      const text_colors = Array.from({ length: count }, (_, index) => [index, 200, 0]);
      hass = {
        ...savedHass,
        states: {
          ...savedHass.states,
          [colorsLamp]: { ...light, attributes: { ...light.attributes, text_colors } },
        },
      };
      await mount("yeelight-cube-color-list-editor-card", { entity: colorsLamp, ...config });
    };
  });
  const tag = "yeelight-cube-color-list-editor-card";

  // --- No control inside another -------------------------------------------
  for (const layout of LAYOUTS)
    for (const picker of [true, false]) {
      const look = await page.evaluate(
        async ({ layout, picker }) => {
          await mountColors(3, {
            list_layout: layout,
            remove_button_style: "default",
            show_hex_input: true,
            enable_color_picker: picker,
          });
          const root = card.shadowRoot;
          return {
            keys: root.querySelectorAll("[data-color-key]").length,
            nested: root.querySelectorAll("[role=button] :is(button, input, [tabindex]), button :is(button, input)").length,
            removes: root.querySelectorAll("button[data-action=remove]").length,
            hints: root.querySelectorAll('[title="Click to change color"]').length,
          };
        },
        { layout, picker },
      );
      const name = `colors ${layout}${picker ? "" : ", no picker"}`;
      assert.equal(look.keys, 3, `${name}: a control per color`);
      assert.equal(look.removes, 3, `${name}: a Remove per color`);
      assert.equal(look.nested, 0, `${name}: no control inside another`);
      if (!picker) assert.equal(look.hints, 0, `${name}: nothing says it can be clicked`);
      else if (["compact", "chips"].includes(layout))
        assert.equal(look.hints, 3, `${name}: its swatches say they can be clicked`);
    }

  // --- A row, a swatch: clicked anywhere, outlined whole --------------------
  for (const [layout, item] of [["rows", ".row-item"], ["grid", ".color-grid-swatch"]]) {
    await page.evaluate(
      (layout) => mountColors(3, { list_layout: layout, remove_button_style: "default", delete_button_inside: true }),
      layout,
    );
    await page.evaluate(() => (window.__pickersShown = []));
    await page.locator(`${tag} ${item}`).nth(1).click({ position: { x: 25, y: 20 } });
    const opened = await page.evaluate(() => {
      const shown = window.__pickersShown.includes("color");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      return shown;
    });
    assert.ok(opened, `colors ${layout}: a click opens the picker`);
    await page.evaluate(() => card.shadowRoot.querySelector('[data-color-key="0"]').focus());
    await page.keyboard.press("ArrowRight");
    const ring = await page.evaluate((item) => {
      const key = card.shadowRoot.activeElement;
      const [a, b] = [key, key.closest(item)].map((node) => node.getBoundingClientRect());
      return {
        style: getComputedStyle(key).outlineStyle,
        clipped: getComputedStyle(key.closest(item)).overflow === "hidden",
        whole: ["left", "top", "width", "height"].every((side) => Math.abs(a[side] - b[side]) < 1),
      };
    }, item);
    assert.deepEqual(ring, { style: "solid", clipped: false, whole: true }, `colors ${layout}: the outline`);
    // Remove, inside the item, still removes and opens nothing.
    await page.evaluate(() => {
      calls.length = 0;
      window.__pickersShown = [];
    });
    await page.locator(`${tag} button[data-action=remove]`).nth(1).click();
    const sent = await t.waitForCall("set_text_colors", `colors ${layout}: Remove`);
    assert.deepEqual(sent.text_colors, [[0, 200, 0], [2, 200, 0]], `colors ${layout}: Remove`);
    assert.deepEqual(await page.evaluate(() => window.__pickersShown), [], `colors ${layout}: no picker with it`);
  }

  // --- Up / down in a grid: the color above or below -------------------------
  for (const layout of ["grid", "chips"]) {
    const rows = await page.evaluate(async (layout) => {
      await mountColors(14, { list_layout: layout });
      const rows = [];
      for (const node of card.shadowRoot.querySelectorAll("[data-color-key]")) {
        const { top } = node.getBoundingClientRect();
        if (!rows.length || Math.abs(rows.at(-1).top - top) > 5) rows.push({ top, keys: [] });
        rows.at(-1).keys.push(node.dataset.colorKey);
      }
      card.shadowRoot.querySelector('[data-color-key="1"]').focus();
      return rows.map(({ keys }) => keys);
    }, layout);
    assert.ok(rows.length > 1 && rows[0].length > 1, `colors ${layout}: in rows (${JSON.stringify(rows)})`);
    const press = async (key) => {
      await page.keyboard.press(key);
      return page.evaluate(() => card.shadowRoot.activeElement?.dataset.colorKey ?? null);
    };
    assert.equal(await press("ArrowDown"), rows[1][1], `colors ${layout}: down, the color below`);
    assert.equal(await press("ArrowUp"), rows[0][1], `colors ${layout}: up, back`);
    assert.equal(await press("ArrowUp"), rows[0][1], `colors ${layout}: up on the first row stays`);
    assert.equal(await press("ArrowLeft"), rows[0][0], `colors ${layout}: left, the previous color`);
  }

  // --- The most colors: the same in both cards ------------------------------
  const limit = await page.evaluate(async (gradient) => {
    const { MAX_TEXT_COLORS } = await import("/custom_components/yeelight_cube/www/color-utils.js");
    const out = { max: MAX_TEXT_COLORS };
    for (const count of [MAX_TEXT_COLORS - 1, MAX_TEXT_COLORS, MAX_TEXT_COLORS + 4]) {
      await mountColors(count, { list_layout: "compact" });
      const add = card.shadowRoot.querySelector("#add-color");
      const colors = [add.disabled, add.title, card.shadowRoot.querySelectorAll("[data-color-key]").length];
      calls.length = 0;
      card._onAddColor();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const added = calls.find((call) => call.service === "set_text_colors")?.data.text_colors.length ?? null;
      await mount(gradient, { entity: colorsLamp });
      const text = card.shadowRoot.querySelector(".gc-color-list .shared-action-button");
      out[count] = { colors, added, text: [text.disabled, text.title] };
    }
    return out;
  }, gradient);
  assert.deepEqual(limit, {
    max: 16,
    15: { colors: [false, "Add Color", 15], added: 16, text: [false, "Add a color"] },
    16: { colors: [true, "At most 16 colors", 16], added: null, text: [true, "At most 16 colors"] },
    // A longer list (a palette's) shows whole.
    20: { colors: [true, "At most 16 colors", 20], added: null, text: [true, "At most 16 colors"] },
  });

  // --- Save as Palette, not confirmed ---------------------------------------
  const messages = await page.evaluate(async () => {
    const shown = [];
    const listen = (event) => shown.push(event.detail.message);
    document.addEventListener("hass-notification", listen);
    await mountColors(2, { list_layout: "compact" });
    const call = card._hass.callService;
    try {
      // Never answered (the queue's time limit, card-command-controller.js).
      card._commands.timeoutMs = 20;
      card._hass.callService = () => new Promise(() => {});
      await card._onSavePalette();
      const silence = shown.splice(0);
      // Refused: Home Assistant has shown it.
      card._hass.callService = () => Promise.reject({ code: "x", message: "refused" });
      await card._onSavePalette();
      return { silence, refused: shown.splice(0) };
    } finally {
      card._hass.callService = call;
      document.removeEventListener("hass-notification", listen);
    }
  });
  assert.deepEqual(messages, {
    silence: ["yeelight_cube.save_palette: no answer from Home Assistant."],
    refused: [],
  });

  // --- The galleries' rows ---------------------------------------------------
  const gallery = async (style, config = {}) => {
    await page.evaluate(
      async ({ style, config }) => {
        const arts = Array.from({ length: 7 }, (_, index) => ({
          name: `Art ${index}`,
          pixels: [{ position: index, color: [255, 0, 0] }],
        }));
        hass = {
          ...savedHass,
          states: {
            ...savedHass.states,
            "sensor.pixel": { state: "7", attributes: { count: 7, pixel_arts: arts } },
          },
        };
        await mount("yeelight-cube-draw-card", {
          entity: "light.a",
          pixelart_sensor: "sensor.pixel",
          style_selector_style: style,
          items_per_page: 0,
          show_matrix_section: false,
          show_colors_section: false,
          ...config,
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
      },
      { style, config },
    );
    // The items by row, as laid out.
    return page.evaluate(() => {
      const rows = new Map();
      for (const node of card.shadowRoot.querySelectorAll("yc-collection-gallery [data-mode][tabindex]")) {
        const top = Math.round(node.getBoundingClientRect().top);
        rows.set(top, [...(rows.get(top) || []), node.dataset.mode]);
      }
      return [...rows.values()];
    });
  };
  for (const [style, config] of [
    ["preview-grid", {}],
    ["preview-mosaic", { preview_size: 100 }],
    ["original", { effect_view: "grid" }],
  ]) {
    const rows = await gallery(style, config);
    assert.ok(rows.length > 1 && rows[0].length > 1, `${style}: laid out in rows (${JSON.stringify(rows)})`);
    const at = () => page.evaluate(() => card.shadowRoot.activeElement?.dataset.mode ?? null);
    const press = async (key) => {
      await page.keyboard.press(key);
      return at();
    };
    await page.evaluate((key) => card.shadowRoot.querySelector(`[data-mode="${key}"]`).focus(), rows[0][1]);
    assert.equal(await press("ArrowDown"), rows[1][1], `${style}: down, the item below`);
    assert.equal(await press("ArrowUp"), rows[0][1], `${style}: up, back`);
    assert.equal(await press("ArrowUp"), rows[0][1], `${style}: up on the first row stays`);
    assert.equal(await press("ArrowRight"), rows[0][2] ?? rows[1][0], `${style}: right, the next item`);
    const last = rows.at(-1);
    await press("End");
    assert.equal(await at(), last.at(-1), `${style}: End`);
    assert.equal(await press("ArrowDown"), last.at(-1), `${style}: down on the last row stays`);
  }
  await page.evaluate(() => {
    hass = savedHass;
    delete window.savedHass;
    delete window.colorsLamp;
    delete window.mountColors;
  });
  console.log(
    "PASS Colors card controls: none inside another in 6 layouts, rows and swatches clicked and outlined whole, no click hint without the picker, at most 16 colors as in the Text card, an unconfirmed palette save says so; galleries: up / down by rows",
  );
};
