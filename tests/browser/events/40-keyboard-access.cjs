// Card events check (tests/card-events-browser.cjs): the cards with the
// keyboard only (keyboard-access.js). The Draw card: Tab reaches the grid,
// arrows move its cursor (shown, read out), Enter / Space use the tool there;
// the tools are pressed or not, Upload opens the file chooser; a mouse click
// shows no cursor. The galleries: one Tab stop in every layout, the arrows
// go from item to item (the Wheel and Album turn), Enter loads; an item's
// Rename and Delete are reached with it. The Colors card in every layout:
// each color a named control, arrows between them, Enter opens the picker,
// Alt + arrows move a color.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page } = t;
  // What the element focused in the card's shadow root is.
  const focused = (describe) =>
    page.evaluate((describe) => {
      const node = card.shadowRoot.activeElement;
      return describe === "key"
        ? (node?.dataset.colorKey ?? null)
        : {
            grid: !!node?.classList.contains("matrix"),
            visible: !!node?.matches(":focus-visible"),
            role: node?.getAttribute("role") ?? null,
            label: node?.getAttribute("aria-label") ?? null,
          };
    }, describe);

  // --- Draw: the grid ------------------------------------------------------
  await page.evaluate(async () => {
    await mount("yeelight-cube-draw-card", {
      entity: "light.a",
      show_pixelart_section: false,
      show_colors_section: false,
    });
    card.matrix = new Array(100).fill("#000000");
    card.selectedColor = "#ff0000";
    card.requestUpdate();
    await card.updateComplete;
    // The tool before the grid takes the focus; Tab goes on from there.
    const tools = card.shadowRoot.querySelectorAll(".toolbar button, .toolbar input");
    tools[tools.length - 1].focus();
  });
  await page.keyboard.press("Tab");
  const grid = await focused("grid");
  assert.deepEqual(
    grid,
    {
      grid: true,
      visible: true,
      role: "application",
      label: "Drawing grid, 20 columns by 5 rows. Arrow keys move, Enter or Space uses the tool.",
    },
    "Tab reaches the drawing grid",
  );
  const cursorState = () =>
    page.evaluate(async () => {
      await card.updateComplete;
      const root = card.shadowRoot;
      const pixels = [...root.querySelectorAll(".matrix .pixel")];
      const outline = getComputedStyle(root.querySelector(".pixel.kb-cursor") || document.body);
      return {
        at: pixels.findIndex((pixel) => pixel.classList.contains("kb-cursor")),
        cursors: root.querySelectorAll(".pixel.kb-cursor").length,
        outlined: outline.outlineStyle === "solid",
        said: root.querySelector(".matrix + .yc-sr-only")?.textContent.trim(),
      };
    });
  assert.deepEqual(
    await cursorState(),
    { at: 0, cursors: 1, outlined: true, said: "Column 1, row 1, off" },
    "the cursor shows on the first cell",
  );
  for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowRight"])
    await page.keyboard.press(key);
  assert.deepEqual(
    await cursorState(),
    { at: 22, cursors: 1, outlined: true, said: "Column 3, row 2, off" },
    "arrows move the cursor",
  );
  await page.keyboard.press("Enter");
  const painted = await page.evaluate(async () => {
    await card.updateComplete;
    const idx = card._drawingView().source[22];
    return { color: card.matrix[idx], undo: card._matrixHistory.length };
  });
  assert.equal(painted.color, "#ff0000", "Enter paints with the pencil");
  assert.equal((await cursorState()).said, "Column 3, row 2, red", "the painted cell read out");
  await page.keyboard.press("End");
  await page.keyboard.press(" ");
  assert.equal((await cursorState()).said, "Column 20, row 2, red", "End, then Space paints");
  // The tools: real buttons, the modes pressed or not.
  const tools = await page.evaluate(() =>
    Object.fromEntries(
      [...card.shadowRoot.querySelectorAll(".toolbar .tool-item")].map((item) => {
        const control = item.querySelector("button, input");
        return [
          item.dataset.tool,
          [control.tagName, control.getAttribute("aria-label"), control.getAttribute("aria-pressed")],
        ];
      }),
    ),
  );
  assert.deepEqual(tools.pencil, ["BUTTON", "Pencil (draw pixels)", "true"]);
  assert.deepEqual(tools.eraser, ["BUTTON", "Eraser", "false"]);
  assert.deepEqual(tools.undo, ["BUTTON", "Undo", null]);
  assert.deepEqual(tools.colorPicker, ["INPUT", "Pick the drawing color", null]);
  // The eraser picked with the keyboard, used on the grid.
  await page.evaluate(() =>
    card.shadowRoot.querySelector('.tool-item[data-tool="eraser"] button').focus(),
  );
  await page.keyboard.press("Space");
  assert.equal(
    await page.evaluate(async () => {
      await card.updateComplete;
      return card.shadowRoot.querySelector('.tool-item[data-tool="eraser"] button').getAttribute("aria-pressed");
    }),
    "true",
    "Space picks the eraser",
  );
  await page.evaluate(() => {
    const tools = card.shadowRoot.querySelectorAll(".toolbar button, .toolbar input");
    tools[tools.length - 1].focus();
  });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(
    (await cursorState()).said,
    "Column 20, row 2, off",
    "Enter erases where the cursor was left",
  );
  // Leaving the grid hides the cursor.
  await page.keyboard.press("Tab");
  assert.equal((await cursorState()).cursors, 0, "no cursor once the grid is left");
  // Upload: a keyboard button that opens the file chooser.
  const upload = await page.evaluate(() => {
    const label = card.shadowRoot.querySelector(".upload-label");
    label.focus();
    return [label.getAttribute("role"), label.tabIndex, label.getAttribute("aria-label")];
  });
  assert.deepEqual(upload, ["button", 0, "Upload an image into the drawing"]);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 3000 }),
    page.keyboard.press("Enter"),
  ]);
  assert.ok(chooser, "Enter on Upload opens the file chooser");
  // The mouse: no cursor, the pixel painted as before.
  await page.evaluate(async () => {
    await mount("yeelight-cube-draw-card", {
      entity: "light.a",
      show_pixelart_section: false,
      show_colors_section: false,
    });
    card.matrix = new Array(100).fill("#000000");
    card.selectedColor = "#00ff00";
    card.requestUpdate();
    await card.updateComplete;
  });
  await page.locator("yeelight-cube-draw-card .matrix .pixel").nth(5).click();
  const mouse = await page.evaluate(async () => {
    await card.updateComplete;
    return {
      color: card.matrix[card._drawingView().source[5]],
      cursors: card.shadowRoot.querySelectorAll(".pixel.kb-cursor").length,
      said: card.shadowRoot.querySelector(".matrix + .yc-sr-only").textContent.trim(),
    };
  });
  assert.deepEqual(mouse, { color: "#00ff00", cursors: 0, said: "" }, "a click paints, no keyboard cursor");

  // --- The gallery's Wheel and Album ---------------------------------------
  for (const style of ["preview-wheel", "preview-album"]) {
    await page.evaluate(async (style) => {
      window.savedHass ??= hass;
      const arts = Array.from({ length: 6 }, (_, index) => ({
        name: `Art ${index}`,
        pixels: [{ position: index, color: [255, 0, 0] }],
      }));
      hass = {
        ...savedHass,
        states: {
          ...savedHass.states,
          "sensor.pixel": { state: "6", attributes: { count: 6, pixel_arts: arts } },
        },
      };
      await mount("yeelight-cube-draw-card", {
        entity: "light.a",
        pixelart_sensor: "sensor.pixel",
        style_selector_style: style,
        show_matrix_section: false,
        show_colors_section: false,
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
      window.loaded = [];
      card._handlePixelArtCanvasClick = async (idx) => loaded.push(idx);
    }, style);
    const items =
      style === "preview-wheel"
        ? "yc-collection-gallery .wheel-item[data-mode]"
        : "yc-collection-gallery .collection-album-entry[data-mode]";
    const state = () =>
      page.evaluate((items) => {
        const nodes = [...card.shadowRoot.querySelectorAll(items)];
        return {
          stops: nodes.filter((node) => node.tabIndex === 0).map((node) => node.dataset.mode),
          focused: card.shadowRoot.activeElement?.dataset.mode ?? null,
        };
      }, items);
    const start = await state();
    assert.equal(start.stops.length, 1, `${style}: one Tab stop (${start.stops})`);
    await page.evaluate((items) => {
      [...card.shadowRoot.querySelectorAll(items)].find((node) => node.tabIndex === 0).focus();
    }, items);
    const [next, previous] = style === "preview-wheel" ? ["ArrowDown", "ArrowUp"] : ["ArrowRight", "ArrowLeft"];
    await page.keyboard.press(next);
    await page.keyboard.press(next);
    await page.keyboard.press(previous);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const moved = await state();
    assert.deepEqual(moved, { stops: ["art:1"], focused: "art:1" }, `${style}: the arrows move, the focus follows`);
    await page.keyboard.press("End");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    assert.deepEqual(await state(), { stops: ["art:5"], focused: "art:5" }, `${style}: End`);
    await page.keyboard.press("Home");
    await page.keyboard.press(next);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await page.keyboard.press("Enter");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    assert.deepEqual(await page.evaluate(() => loaded), [1], `${style}: Enter loads the item`);
  }
  // --- The gallery's other layouts ------------------------------------------
  for (const style of ["preview-list", "preview-grid", "preview-mosaic", "preview-strip", "original", "chips", "filled"]) {
    await page.evaluate(async (style) => {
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
        items_per_page: 4,
        allow_rename: true,
        show_search: true,
        show_matrix_section: false,
        show_colors_section: false,
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      window.loaded = [];
      card._handlePixelArtCanvasClick = async (idx) => loaded.push(idx);
      card.shadowRoot.querySelector(".yc-gallery-search").focus();
      window.gallery = card.shadowRoot.querySelector("yc-collection-gallery");
    }, style);
    const now = () =>
      page.evaluate(async () => {
        await gallery.updateComplete;
        const node = card.shadowRoot.activeElement;
        return node?.dataset.mode ?? (node?.classList.contains("yc-item-action") ? node.title : null);
      });
    const stops = () =>
      page.evaluate(() =>
        [...gallery.querySelectorAll("[data-mode][tabindex], .yc-item-action")]
          .filter((node) => node.tabIndex === 0)
          .map((node) => node.dataset.mode ?? node.title),
      );
    // From the search field, past the filters beside it when there are some.
    const enter = async () => {
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press("Tab");
        const at = await now();
        if (at) return at;
      }
      return null;
    };
    const editable = !["chips", "filled"].includes(style);
    assert.equal(await enter(), "art:0", `${style}: Tab reaches the first item`);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.equal(await now(), "art:2", `${style}: the arrows go from item to item`);
    const reached = await stops();
    assert.deepEqual(
      reached.filter((stop) => stop.startsWith("art:")),
      ["art:2"],
      `${style}: one Tab stop`,
    );
    assert.deepEqual(
      reached.slice(1),
      editable ? ["Delete Art 2", "Rename Art 2"] : [],
      `${style}: only its own controls with it`,
    );
    if (editable) {
      await page.keyboard.press("Tab");
      assert.equal(await now(), "Delete Art 2", `${style}: Tab goes on to its controls`);
      await page.keyboard.press("Shift+Tab");
    }
    await page.keyboard.press("End");
    const last = style.startsWith("preview-strip") || !editable ? "art:6" : "art:3";
    assert.equal(await now(), last, `${style}: End, the last item shown`);
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
    assert.deepEqual(await page.evaluate(() => loaded), [1], `${style}: Enter loads the item`);
    assert.equal(await now(), "art:1", `${style}: the focus stays on it`);
  }
  await page.evaluate(() => {
    hass = savedHass;
    delete window.savedHass;
    delete window.gallery;
  });

  // --- The Colors card ------------------------------------------------------
  const LAYOUTS = ["compact", "chips", "tiles", "rows", "grid", "cards"];
  for (const layout of LAYOUTS) {
    const shown = await page.evaluate(async (layout) => {
      window.savedHass ??= hass;
      const light = savedHass.states["light.a"];
      hass = {
        ...savedHass,
        states: {
          ...savedHass.states,
          // A lamp of its own: the colors set here never show on light.a.
          "light.kb": {
            ...light,
            attributes: {
              ...light.attributes,
              text_colors: [
                [255, 0, 0],
                [0, 255, 0],
                [0, 0, 255],
              ],
            },
          },
        },
      };
      await mount("yeelight-cube-color-list-editor-card", { entity: "light.kb", list_layout: layout });
      const root = card.shadowRoot;
      const keys = [...root.querySelectorAll("[data-color-key]")];
      return {
        keys: keys.map((node) => [node.tabIndex, node.getAttribute("role"), node.getAttribute("aria-label")]),
        shortcuts: keys[0]?.getAttribute("aria-keyshortcuts"),
        removes: [...root.querySelectorAll("button[data-action=remove]")].map((node) => node.getAttribute("aria-label")),
        colorInputs: root.querySelectorAll('#color-list input[type="color"]').length,
      };
    }, layout);
    assert.deepEqual(
      shown.keys.map(([tab, role, label]) => [tab, role, label.replace(/, #.*/, "")]),
      [
        [0, "button", "Color 1 of 3"],
        [0, "button", "Color 2 of 3"],
        [0, "button", "Color 3 of 3"],
      ],
      `colors ${layout}: one named keyboard control per color`,
    );
    assert.equal(shown.shortcuts, "Alt+ArrowLeft Alt+ArrowRight", `colors ${layout}: Alt + arrows`);
    assert.ok(
      shown.removes.length === 0 || shown.removes.join() === "Remove color 1,Remove color 2,Remove color 3",
      `colors ${layout}: remove buttons named (${shown.removes})`,
    );
    assert.equal(shown.colorInputs, 0, `colors ${layout}: no hidden color input`);
    // Arrows between the colors, Enter opens the picker on the one focused.
    await page.evaluate(() => {
      window.__pickersShown = [];
      card.shadowRoot.querySelector('[data-color-key="0"]').focus();
    });
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await focused("key"),
      "1",
      `colors ${layout}: ArrowRight goes to the next color`,
    );
    await page.keyboard.press("Enter");
    const picker = await page.evaluate(() => {
      const shown = (window.__pickersShown || []).includes("color");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      return shown;
    });
    assert.ok(picker, `colors ${layout}: Enter opens the color picker`);
    // Alt + ArrowRight moves the color one place on, the focus with it.
    const before = await page.evaluate(() => {
      calls.length = 0;
      return card._renderedColors;
    });
    await page.keyboard.press("Alt+ArrowRight");
    const after = await t.waitForCall("set_text_colors", `colors ${layout}: Alt + ArrowRight`);
    assert.deepEqual(after.text_colors, [before[0], before[2], before[1]], `colors ${layout}: color 2 moved to 3`);
    assert.equal(
      await focused("key"),
      "2",
      `colors ${layout}: the focus follows the color`,
    );
  }
  await page.evaluate(() => {
    hass = savedHass;
    delete window.savedHass;
  });
  console.log(
    "PASS keyboard and screen readers: Draw grid (Tab, arrows, Enter / Space with pencil and eraser, cursor shown and read out, none for the mouse), tools pressed, Upload opens the file chooser; every gallery layout one Tab stop, arrows with the focus, an item's controls after it, Enter loads; Colors card in 6 layouts: named controls, arrows, Enter opens the picker, Alt + arrows move a color",
  );
};
