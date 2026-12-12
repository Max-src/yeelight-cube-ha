// Card events check (tests/card-events-browser.cjs): the Text card's text
// input (the Show button in the card's button style; "Apply to lamp
// automatically" sends a moment after typing, without the button), its two
// active labels (each on its own), "Apply to" (a choice group, with the
// color modes only), the grouping (no layout that is itself a gallery), and
// its editor in the card's order (the grouping before the lists inside).
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page, gradient } = t;
  const result = await page.evaluate(async (tag) => {
    const saved = hass;
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    hass = {
      ...saved,
      states: {
        ...saved.states,
        "light.a": {
          ...light,
          attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic", custom_text: "II" },
        },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, native: { I } }, font_metrics: {} } },
      },
    };
    const settle = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
    const out = {};

    // The Show button: the shared action button, in the chosen style.
    await mount(tag, { entity: "light.a", style_selector_style: "filled", text_input_buttons_style: "pill", text_input_buttons_content_mode: "icon" });
    let root = card.shadowRoot;
    const button = () => root.querySelector('.text-section button[type="submit"]');
    out.button = {
      pill: button()?.classList.contains("btn-style-pill") ?? null,
      icon: !!button()?.querySelector("ha-icon"),
      text: button()?.querySelector(".btn-text")?.textContent ?? null,
    };

    // Apply automatically: no button, sent a moment after the last key.
    await mount(tag, { entity: "light.a", style_selector_style: "filled", text_auto_apply: true });
    root = card.shadowRoot;
    out.autoButton = !!button();
    const input = root.querySelector(".gc-text-input");
    for (const value of ["H", "He", "Hey"]) {
      input.value = value;
      input.dispatchEvent(new Event("input"));
      await settle(100);
    }
    out.beforePause = calls.filter((call) => call.service === "set_custom_text").length;
    await settle(1000);
    out.autoSent = calls.filter((call) => call.service === "set_custom_text").map((call) => call.data.text);

    // The labels, each on its own.
    const chips = () => [...card.shadowRoot.querySelectorAll(".yc-active-labels .yc-active-label-text")].map((chip) => chip.textContent.trim());
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_active_mode_label: true, show_active_font_label: false });
    out.modeOnly = chips();
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_active_font_label: true });
    out.fontOnly = chips();
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_active_mode_label: true });
    out.earlierBoth = chips();

    // "Apply to": a choice group in the card's style; with the color modes only.
    await mount(tag, { entity: "light.a", style_selector_style: "filled", panel_buttons_style: "outline" });
    out.panel = [...card.shadowRoot.querySelectorAll(".gc-panel-choice [role=radio]")].map((radio) => radio.dataset.value);
    await mount(tag, { entity: "light.a", style_selector_style: "filled", panel_buttons_style: "minimal" });
    out.oldStyle = card.shadowRoot.querySelectorAll(".gc-panel-choice [role=tab]").length;
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_mode_selector: false });
    out.fontsOnlyPanel = !!card.shadowRoot.querySelector(".gc-panel-choice");

    // A grouping that is itself a gallery (a carousel): tabs instead.
    await mount(tag, { entity: "light.a", style_selector_style: "preview-carousel", selectors_layout: "carousel" });
    out.carouselGroup = card.shadowRoot.querySelector("yc-sections")?.getAttribute("layout");

    // Colors: a swatch per text color, + and -, the background; each sent.
    const colorLamp = (attributes) => ({
      ...hass,
      states: { ...hass.states, "light.a": { ...hass.states["light.a"], attributes: { ...hass.states["light.a"].attributes, ...attributes } } },
    });
    hass = colorLamp({ text_colors: [[255, 0, 0], [0, 0, 255]], background_color: [0, 0, 0] });
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    calls.length = 0;
    let root2 = card.shadowRoot;
    const swatches = () =>
      [...root2.querySelectorAll(".gc-color-list .gc-color-swatch")].map((swatch) => swatch.getAttribute("title").split(": ")[1]);
    // The cards' picker (a hidden color input, its native chooser recorded
    // by the harness): a color being chosen, then picked.
    const pick = async (swatch, hex, { done = true } = {}) => {
      swatch.click();
      const picker = document.querySelector('input[type="color"][aria-label="Choose color"]');
      picker.value = hex;
      picker.dispatchEvent(new Event("input"));
      await settle();
      const choosing = swatches();
      if (done) picker.dispatchEvent(new Event("change"));
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      await settle();
      return choosing;
    };
    out.swatches = swatches();
    out.whileChoosing = await pick(root2.querySelector(".gc-color-swatch"), "#00ff00");
    out.colorSent = calls.filter((call) => call.service === "set_text_colors").map((call) => call.data.text_colors);
    out.shownAtOnce = swatches();
    calls.length = 0;
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    root2 = card.shadowRoot;
    await pick(root2.querySelector(".gc-color-swatch"), "#123456", { done: false });
    out.cancelled = { sent: calls.filter((call) => call.service === "set_text_colors").length, shown: swatches() };
    root2.querySelectorAll(".gc-color-list button.shared-action-button")[0].click();
    await settle();
    out.added = calls.filter((call) => call.service === "set_text_colors").at(-1)?.data.text_colors.length;
    await pick(root2.querySelector(".gc-background .gc-color-swatch"), "#000028");
    out.backgroundSent = calls.filter((call) => call.service === "set_background_color").map((call) => call.data.color);
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_background_color: false });
    root2 = card.shadowRoot;
    out.noBackground = !root2.querySelector(".gc-background");
    await mount(tag, { entity: "light.a", style_selector_style: "filled", show_text_colors: false });
    out.noColors = !card.shadowRoot.querySelector(".gc-colors");

    // The angle: only with a color mode that uses it, unless always.
    const angleShown = async (mode, config = {}) => {
      hass = colorLamp({ mode });
      await mount(tag, { entity: "light.a", style_selector_style: "filled", ...config });
      return !!card.shadowRoot.querySelector(".angle-section");
    };
    out.angle = {
      solid: await angleShown("Solid Color"),
      angle: await angleShown("Angle Gradient"),
      letterAngle: await angleShown("Letter Angle Gradient"),
      always: await angleShown("Solid Color", { angle_visibility: "always" }),
      off: await angleShown("Angle Gradient", { show_angle_section: false }),
    };
    // The modes' short names, the full one kept as the item's name.
    out.modeLabels = (card.shadowRoot.querySelector("yc-collection-gallery.mode-gallery")?.items || [])
      .slice(0, 3).map((item) => [item.name, item.label]);

    // The editor: the card's order, top to bottom.
    const editor = await customElements.get(tag).getConfigElement();
    editor.hass = hass;
    const editorLook = async (config) => {
      editor.setConfig({ type: `custom:${tag}`, entity: "light.a", ...config });
      document.querySelector("main").replaceChildren(editor);
      await editor.updateComplete;
      const sections = [...editor.shadowRoot.querySelectorAll(".editor-card")];
      const section = (title) =>
        sections.find((node) => node.querySelector(".editor-card-header")?.textContent.trim().startsWith(title));
      const boxes = (node) => [...node.querySelectorAll(":scope .yc-settings-box-title")].map((title) => title.textContent.trim());
      const toggles = (node) => [...node.querySelectorAll(".toggle-label")].map((label) => label.textContent.trim());
      const selector = section("Color Mode and Font Selector");
      const layouts = [...selector.querySelectorAll(".form-row")]
        .find((row) => row.querySelector("label")?.textContent.trim() === "Layout");
      return {
        titles: sections.map((node) => node.querySelector(".editor-card-header")?.textContent.trim()),
        text: toggles(section("Text Input")),
        textBoxes: boxes(section("Text Input")),
        // The active label: in Global Settings, as on every card.
        labels: toggles(section("Global Settings")).filter((label) => label.startsWith("Show Active")),
        selectorBoxes: boxes(selector),
        layouts: [...(layouts?.querySelectorAll("[data-value]") || [])].map((choice) => choice.dataset.value),
        modesBox: toggles(selector).filter((label) => label.startsWith('Show "Apply')),
      };
    };
    out.editor = await editorLook({});
    out.editorAuto = await editorLook({ text_auto_apply: true });
    out.editorFontsOnly = await editorLook({ show_mode_selector: false });
    hass = saved;
    return out;
  }, gradient);

  assert.deepEqual(result.swatches, ["#ff0000", "#0000ff"], "colors: a swatch per text color");
  assert.deepEqual(result.whileChoosing, ["#00ff00", "#0000ff"], "colors: the swatch follows the color being chosen");
  assert.deepEqual(result.colorSent, [[[0, 255, 0], [0, 0, 255]]], "colors: sent once picked");
  assert.deepEqual(result.cancelled, { sent: 0, shown: ["#ff0000", "#0000ff"] }, "colors: closed without a pick, nothing sent, the lamp's again");
  assert.deepEqual(result.shownAtOnce, ["#00ff00", "#0000ff"], "colors: shown at once");
  assert.equal(result.added, 3, "colors: + adds one");
  assert.deepEqual(result.backgroundSent, [[0, 0, 40]], "background: sent");
  assert.equal(result.noBackground, true, "background: can be hidden");
  assert.equal(result.noColors, true, "colors: can be hidden");
  assert.deepEqual(result.angle, { solid: false, angle: true, letterAngle: true, always: true, off: false }, "angle: only with the angle modes, unless always");
  assert.deepEqual(result.modeLabels, [["Solid Color", "Solid"], ["Letter Gradient", "Per Letter"], ["Column Gradient", "Columns"]], "short mode names");
  // A text color dragged to its place: the new order sent.
  await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    window.__beforeDrag = hass;
    hass = {
      ...hass,
      states: { ...hass.states, "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", text_colors: [[255, 0, 0], [0, 255, 0], [0, 0, 255]] } } },
    };
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    calls.length = 0;
  }, gradient);
  const swatch = page.locator(`${gradient} .gc-color-list .gc-color-swatch`);
  const from = await swatch.nth(0).boundingBox();
  const to = await swatch.nth(2).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++)
    await page.mouse.move(from.x + from.width / 2 + ((to.x + to.width - from.x) * step) / 8, from.y + from.height / 2);
  await page.mouse.up();
  const reordered = await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const sent = calls.filter((call) => call.service === "set_text_colors").map((call) => call.data.text_colors);
    const picker = !!document.querySelector('input[type="color"][aria-label="Choose color"]');
    hass = window.__beforeDrag;
    return { sent, picker };
  });
  assert.deepEqual(reordered.sent, [[[0, 255, 0], [0, 0, 255], [255, 0, 0]]], "colors: dragged to their place, the new order sent");
  assert.equal(reordered.picker, false, "colors: a drag opens no picker");

  assert.deepEqual(result.button, { pill: true, icon: true, text: null }, "Show: a Pill button, icon only");
  assert.equal(result.autoButton, false, "apply automatically: no Show button");
  assert.equal(result.beforePause, 0, "apply automatically: nothing while typing");
  assert.deepEqual(result.autoSent, ["Hey"], "apply automatically: the text once typing stops");
  assert.deepEqual(result.modeOnly, ["Solid Color"], "the color mode's label alone");
  assert.deepEqual(result.fontOnly, ["Basic"], "the font's label alone");
  assert.deepEqual(result.earlierBoth, ["Solid Color", "Basic"], "an earlier card's single label: both, as before");
  assert.deepEqual(result.panel, ["text", "panel"], "Apply to: Outline buttons, Text or Whole Panel");
  assert.equal(result.oldStyle, 2, "Apply to: an earlier toggle style shows as tabs");
  assert.equal(result.fontsOnlyPanel, false, "Apply to: not with the fonts alone");
  assert.equal(result.carouselGroup, "tabs", "grouping: a carousel of carousels becomes tabs");
  const order = result.editor.titles;
  assert.ok(order.indexOf("Text Input") < order.indexOf("Text Controls"), "editor: the card's order");
  assert.ok(!order.includes("Active Color Mode and Font"), "editor: the active label in Global Settings");
  assert.ok(!order.includes("Apply to Whole Panel"), "editor: no section of its own for Apply to");
  assert.deepEqual(result.editor.text, ["Show Text Input", "Apply to Lamp Automatically"]);
  assert.deepEqual(result.editor.textBoxes, ["Show Button"], "editor: the Show button's style");
  assert.deepEqual(result.editorAuto.textBoxes, [], "editor: no button style when applied automatically");
  assert.deepEqual(result.editor.labels, ["Show Active Color Mode", "Show Active Font"], "editor: a switch per label");
  const boxes = result.editor.selectorBoxes;
  assert.ok(boxes.indexOf("Grouping") < boxes.indexOf("Lists (Color Modes and Fonts)"), "editor: the grouping before the lists inside");
  assert.ok(boxes.indexOf("Lists (Color Modes and Fonts)") < boxes.indexOf("Color Modes"), "editor: then each list");
  assert.ok(boxes.indexOf("Color Modes") < boxes.indexOf("Fonts"));
  assert.deepEqual(result.editor.layouts, ["compact", "tabs", "dropdown", "grouped"], "editor: groupings that are not galleries");
  assert.equal(result.editor.modesBox.length, 1, "editor: Apply to under the color modes");
  assert.deepEqual(result.editorFontsOnly.modesBox, [], "editor: no Apply to with the fonts alone");
  assert.ok(!result.editorFontsOnly.selectorBoxes.includes("Grouping"), "editor: no grouping for one list");
  console.log("PASS Text card layout: Show button styled, apply automatically, a label each, Apply to with the color modes, groupings that are not galleries, editor in the card's order; colors and background; angle only with the angle modes; short mode names");
};
