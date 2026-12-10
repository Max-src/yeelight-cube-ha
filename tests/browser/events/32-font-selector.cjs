// Card events check (tests/card-events-browser.cjs): the Text card (formerly
// Gradient): its font selector (a tile per font showing the lamp's text in
// it, from the Font Characters sensor until the backend's tiles arrive;
// whether it fits; a pick shown at once and sent; the editor's font list; a
// hint while the lamp shows no text), its text box, and its two types.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page, gradient } = t;
  const result = await page.evaluate(async (tag) => {
    const saved = hass;
    const light = hass.states["light.a"];
    // Three fonts (the sensor always has Native): "I" one column wide, or two.
    const I1 = [0, 20, 40, 60, 80];
    const I2 = [...I1, 1, 21, 41, 61, 81];
    const lamp = (attributes) => ({
      ...saved,
      states: {
        ...saved.states,
        "light.a": { ...light, attributes: { ...light.attributes, ...attributes } },
        "sensor.font_characters": {
          state: "ok",
          attributes: {
            font_maps: { basic: { I: I1 }, fat: { I: I2 }, native: { I: I1 } },
            font_metrics: {},
          },
        },
      },
    });
    hass = lamp({ content_mode: "Matrix", mode: "Solid Color", font: "basic", custom_text: "IIIIIIII", alignment: "left" });
    // The fonts alone (the color modes hidden): no group.
    await mount(tag, { entity: "light.a", style_selector_style: "preview-grid", show_mode_selector: false });
    hass = saved;
    const galleries = () => card.shadowRoot.querySelectorAll("yc-collection-gallery");
    const fonts = card.shadowRoot.querySelector("yc-collection-gallery.font-gallery");
    await fonts.updateComplete;
    const items = fonts.items.map((item) => ({ font: item.dataMode, meta: item.meta }));
    const lit = fonts.items.map((item) => item.colorData.filter((c) => c.some(Boolean)).length);
    const tiles = fonts.querySelectorAll("[data-mode]").length;
    const hintWithText = !!card.shadowRoot.querySelector(".gc-font-hint");
    const sent = [];
    card.hass = {
      ...card._hass,
      callService: async (domain, service, data) => sent.push([service, data]),
    };
    fonts.querySelector('[data-mode="fat"]').click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await card.updateComplete;
    const shown = card.shadowRoot.querySelector(".font-gallery").active;
    // The lamp shows a clock: the font only shows with a text.
    card.hass = lamp({ content_mode: "Clock", font: "fat" });
    await card.updateComplete;
    const hintWithClock = card.shadowRoot.querySelector(".gc-font-hint")?.textContent;
    // Hidden in the editor: no font selector.
    card.setConfig({ entity: "light.a", style_selector_style: "filled", show_font_selector: false });
    await card.updateComplete;
    const hidden = galleries().length;
    // The editor lists every font, and the font selector's layouts.
    const editor = await customElements.get(tag).getConfigElement();
    editor.hass = card._hass;
    editor.setConfig({ entity: "light.a" });
    document.querySelector("main").append(editor);
    await editor.updateComplete;
    const editorText = editor.shadowRoot.textContent;
    editor.remove();
    return { items, lit, tiles, hintWithText, sent, shown, hintWithClock, hidden, editorText };
  }, gradient);
  assert.deepEqual(result.items, [
    { font: "basic", meta: "Fits: 15 of 20 columns" },
    { font: "fat", meta: "Scrolls: 23 columns" },
    { font: "native", meta: "Fits: 15 of 20 columns" },
  ], "font selector: a tile per font, whether the text fits");
  assert.deepEqual(result.lit, [40, 70, 40], "font selector: the lamp's text in each font");
  assert.equal(result.tiles, 3, "font selector: the tiles are drawn");
  assert.equal(result.hintWithText, false, "font selector: no hint while the lamp shows text");
  assert.deepEqual(
    result.sent
      .filter(([service]) => service === "set_font")
      .map(([service, data]) => [service, data.font]),
    [["set_font", "fat"]],
    "font selector: a pick is sent",
  );
  assert.equal(result.shown, "fat", "font selector: a pick shows at once");
  assert.match(result.hintWithClock || "", /displays text/, "font selector: hint without a text");
  assert.equal(result.hidden, 1, "font selector: hidden by show_font_selector");
  assert.match(result.editorText, /Color Mode and Font Selector/, "editor: one selector section");
  assert.match(result.editorText, /Show Fonts/, "editor: the fonts can be hidden");

  // --- The text box ----------------------------------------------------------
  const text = await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    const lamp = (attributes) => ({
      ...hass,
      states: {
        ...hass.states,
        "light.a": { ...light, attributes: { ...light.attributes, ...attributes } },
      },
    });
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    const sent = [];
    let release;
    const held = new Promise((resolve) => (release = resolve));
    const showClock = lamp({ content_mode: "Clock", mode: "Clock", matrix_mode: "Row Gradient", custom_text: "OLD" });
    card.hass = {
      ...showClock,
      callService: async (domain, service, data) => {
        sent.push([service, data]);
        if (service === "set_custom_text") await held;
      },
    };
    await card.updateComplete;
    const input = card.shadowRoot.querySelector(".gc-text-input");
    const button = () => card.shadowRoot.querySelector(".gc-text-send");
    const before = { value: input.value, disabled: button().disabled };
    input.value = "Hello";
    input.dispatchEvent(new Event("input"));
    await card.updateComplete;
    const typed = button().disabled;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    card.shadowRoot.querySelector(".text-section").requestSubmit();
    await card.updateComplete;
    const whileSending = { value: card.shadowRoot.querySelector(".gc-text-input").value, disabled: button().disabled };
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await card.updateComplete;
    // Until the lamp reports it, the box keeps the sent text.
    const afterSend = card.shadowRoot.querySelector(".gc-text-input").value;
    card.hass = { ...lamp({ content_mode: "Matrix", mode: "Row Gradient", custom_text: "Hello" }), callService: card._hass.callService };
    await card.updateComplete;
    const reported = card.shadowRoot.querySelector(".gc-text-input").value;
    return {
      before,
      typed,
      whileSending,
      afterSend,
      reported,
      sent: sent.filter(([service]) => service.startsWith("set_")).map(([service, data]) => [service, data.text ?? data.mode]),
      picker: (window.customCards || []).map((entry) => entry.type).filter((type) => /text|gradient/.test(type)),
      oldType: !!customElements.get("yeelight-cube-gradient-card"),
      stub: customElements.get(tag).getStubConfig(hass).type,
    };
  }, gradient);
  assert.deepEqual(text.before, { value: "OLD", disabled: true }, "text box: the lamp's text, nothing to send");
  assert.equal(text.typed, false, "text box: a typed text can be sent");
  assert.deepEqual(text.whileSending, { value: "Hello", disabled: true }, "text box: sent once, kept while sent");
  assert.equal(text.afterSend, "Hello", "text box: the sent text until the lamp reports it");
  assert.equal(text.reported, "Hello");
  assert.deepEqual(
    text.sent,
    [["set_custom_text", "Hello"], ["set_mode", "Row Gradient"]],
    "text box: the text, then the lamp back to its text mode from its clock",
  );
  assert.deepEqual(text.picker, ["yeelight-cube-text-card"], "the card picker offers the Text card");
  assert.equal(text.oldType, true, "dashboards with the former Gradient card keep working");
  assert.equal(text.stub, "custom:yeelight-cube-text-card");

  // --- Grouped: the two selectors in the shared section layouts ------------
  const grouped = await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    const saved = hass;
    hass = {
      ...hass,
      states: {
        ...hass.states,
        "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic", custom_text: "II" } },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, native: { I } }, font_metrics: {} } },
      },
    };
    // Both shown: always grouped (tabs by default).
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    hass = saved;
    const root = card.shadowRoot;
    const tabs = () => [...root.querySelectorAll('.gc-selectors [role="tab"]')].map((tab) => tab.textContent.trim());
    const shown = () => ({
      modes: !!root.querySelector(".mode-gallery"),
      fonts: !!root.querySelector(".font-gallery"),
      titled: !!root.querySelector(".font-section .gc-section-title"),
    });
    const first = { tabs: tabs(), ...shown() };
    // The panel toggle, drawn in the section layout: its click is the card's.
    const panel = [];
    const errors = [];
    const onError = (event) => errors.push(event.message);
    window.addEventListener("error", onError);
    card.hass = { ...card._hass, callService: async (domain, service, data) => panel.push([service, data.full_panel]) };
    root.querySelector(".gc-selectors .panel-toggle")?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await card.updateComplete;
    window.removeEventListener("error", onError);
    first.panel = { sent: panel.filter(([service]) => service === "set_full_panel"), errors };
    [...root.querySelectorAll('.gc-selectors [role="tab"]')].find((tab) => tab.textContent.includes("Font")).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await card.updateComplete;
    const second = shown();
    const sent = [];
    card.hass = { ...card._hass, callService: async (domain, service, data) => sent.push([service, data.font]) };
    root.querySelector('.font-gallery [data-mode="native"]').click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Another layout of the same switch: a dropdown.
    card.setConfig({ ...card.config, selectors_layout: "dropdown" });
    await card.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const dropdown = !!root.querySelector(".gc-selectors select");
    // One layout for both: the fonts follow the color modes' (buttons here).
    card.setConfig({ ...card.config, selectors_layout: "tabs" });
    await card.updateComplete;
    [...root.querySelectorAll('.gc-selectors [role="tab"]')].find((tab) => tab.textContent.includes("Font")).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const fontTiles = () => root.querySelector(".font-gallery")?.items.some((item) => item.colorData) ?? null;
    const buttons = fontTiles();
    card.setConfig({ ...card.config, style_selector_style: "preview-list" });
    await card.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const tiles = fontTiles();
    // The whole selector hidden: no gallery, the panel toggle stays.
    card.setConfig({ ...card.config, show_selectors: false });
    await card.updateComplete;
    const hiddenAll = {
      galleries: root.querySelectorAll("yc-collection-gallery").length,
      group: !!root.querySelector(".gc-selectors"),
      panel: !!root.querySelector(".panel-toggle"),
    };
    // The color modes hidden: the fonts alone, the panel toggle still there.
    card.setConfig({ ...card.config, show_selectors: true, show_mode_selector: false });
    await card.updateComplete;
    const fontsAlone = {
      group: !!root.querySelector(".gc-selectors"),
      fonts: !!root.querySelector(".font-gallery"),
      panel: !!root.querySelector(".panel-toggle"),
    };
    return { first, second, sent: sent.filter(([service]) => service === "set_font"), dropdown, buttons, tiles, hiddenAll, fontsAlone };
  }, gradient);
  assert.deepEqual(grouped.first.panel, { sent: [["set_full_panel", true]], errors: [] }, "grouped: the panel toggle works in the section layout");
  delete grouped.first.panel;
  assert.deepEqual(grouped.first, { tabs: ["Color mode", "Font"].map((t) => grouped.first.tabs.find((x) => x.includes(t))), modes: true, fonts: false, titled: false }, "grouped: tabs, the color modes first");
  assert.equal(grouped.first.tabs.length, 2);
  assert.deepEqual(grouped.second, { modes: false, fonts: true, titled: false }, "grouped: the Font tab shows the fonts");
  assert.deepEqual(grouped.sent, [["set_font", "native"]], "grouped: a font picked in its tab is sent");
  assert.equal(grouped.dropdown, true, "grouped: every shared section layout (a dropdown)");
  assert.equal(grouped.buttons, false, "one layout: buttons for the color modes, buttons for the fonts");
  assert.equal(grouped.tiles, true, "one layout: a preview list for both");
  assert.deepEqual(grouped.hiddenAll, { galleries: 0, group: false, panel: true }, "show_selectors: both hidden, the panel toggle stays");
  assert.deepEqual(grouped.fontsAlone, { group: false, fonts: true, panel: true }, "the color modes hidden: the fonts alone");

  // --- Side by side: the fonts as wide as the color modes; both chips ------
  const side = await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    const saved = hass;
    hass = {
      ...hass,
      states: {
        ...hass.states,
        "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic", custom_text: "II" } },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, native: { I } }, font_metrics: {} } },
      },
    };
    await mount(tag, {
      entity: "light.a",
      style_selector_style: "preview-album",
      selectors_layout: "side",
      show_search: true,
      show_active_mode_label: true,
      item_labels: { basic: "Plain" },
    });
    hass = saved;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const root = card.shadowRoot;
    const width = (selector) => Math.round(root.querySelector(selector).getBoundingClientRect().width);
    return {
      galleries: [width(".mode-gallery"), width(".font-gallery")],
      search: [width(".mode-gallery .yc-gallery-tools input"), width(".font-gallery .yc-gallery-tools input")],
      chips: [...root.querySelectorAll(".gc-active-mode-row .gc-aml-text")].map((chip) => chip.textContent.trim()),
    };
  }, gradient);
  assert.equal(side.galleries[0], side.galleries[1], "side by side: the fonts as wide as the color modes");
  assert.equal(side.search[0], side.search[1], "side by side: the same search field");
  assert.deepEqual(side.chips, ["Solid Color", "Plain"], "the active mode and font chips (renamed)");

  // --- A tab switched away and back keeps its gallery's page -------------
  const pages = await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    const saved = hass;
    const lamp = (font) => ({
      ...saved,
      states: {
        ...saved.states,
        "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font, custom_text: "II" } },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, fat: { I }, native: { I }, comic: { I } }, font_metrics: {} } },
      },
    });
    hass = lamp("comic");
    await mount(tag, { entity: "light.a", style_selector_style: "preview-grid", items_per_page: 2 });
    hass = saved;
    const root = card.shadowRoot;
    const sleep = () => new Promise((resolve) => setTimeout(resolve, 60));
    const gallery = () => root.querySelector(".font-gallery");
    const tab = (name) =>
      [...root.querySelectorAll('.gc-selectors [role="tab"]')].find((one) => one.textContent.includes(name)).click();
    tab("Font");
    await sleep();
    const opened = gallery().page; // the active font's page
    gallery()._changePage(0);
    await gallery().updateComplete;
    tab("Color");
    await sleep();
    tab("Font");
    await sleep();
    const kept = gallery().page;
    // A font made active while away: its page.
    tab("Color");
    await sleep();
    card.hass = lamp("native");
    await sleep();
    tab("Font");
    await sleep();
    return { opened, kept, newActive: gallery().page };
  }, gradient);
  assert.deepEqual(pages, { opened: 1, kept: 0, newActive: 1 }, "a tab switched away and back keeps its page; a font made active meanwhile shows its page");

  // --- The scroll style ------------------------------------------------------
  const scroll = await page.evaluate(async (tag) => {
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    const lamp = (attributes) => ({
      ...hass,
      states: {
        ...hass.states,
        "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic", scroll_style: "bounce", ...attributes } },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, native: { I } }, font_metrics: {} } },
      },
    });
    const saved = hass;
    hass = lamp({ custom_text: "I".repeat(15) });
    await mount(tag, { entity: "light.a", style_selector_style: "filled" });
    hass = saved;
    const root = card.shadowRoot;
    const tabs = () => [...root.querySelectorAll(".gc-scroll-row [role=tab]")];
    const state = () => ({
      active: tabs().find((tab) => tab.getAttribute("aria-selected") === "true")?.dataset.tab,
      icons: tabs().filter((tab) => tab.querySelector("svg")).length,
      note: root.querySelector(".gc-scroll-row .gc-scroll-hint")?.textContent ?? null,
    });
    const wide = state();
    const sent = [];
    card.hass = { ...lamp({ custom_text: "I".repeat(15) }), callService: async (domain, service, data) => sent.push([service, data.style]) };
    tabs().find((tab) => tab.dataset.tab === "loop_after_exit").click();
    await card.updateComplete;
    const picked = state().active;
    // A text that fits: dimmed, with a line; hidden with "when it scrolls".
    card.hass = lamp({ custom_text: "II", scroll_style: "loop_after_exit" });
    await card.updateComplete;
    const fits = state();
    card.setConfig({ ...card.config, scroll_style_visibility: "scrolling" });
    await card.updateComplete;
    const hiddenWhenFits = tabs().length;
    // Icons only: the labels stay named.
    card.setConfig({ ...card.config, scroll_style_visibility: "always", scroll_style_content: "icon" });
    await card.updateComplete;
    const iconsOnly = {
      bar: !!root.querySelector(".gc-scroll-row .yc-tabs-icons-only"),
      names: tabs().map((tab) => tab.getAttribute("title")),
    };
    return { wide, sent: sent.filter(([service]) => service === "set_scroll_style"), picked, fits, hiddenWhenFits, iconsOnly };
  }, gradient);
  assert.deepEqual(scroll.wide, { active: "bounce", icons: 3, note: null }, "scroll style: the lamp's, three icons, no note while it scrolls");
  assert.deepEqual(scroll.sent, [["set_scroll_style", "loop_after_exit"]], "scroll style: a pick is sent");
  assert.equal(scroll.picked, "loop_after_exit", "scroll style: a pick shows at once");
  assert.equal(scroll.fits.active, "loop_after_exit");
  assert.match(scroll.fits.note, /does not scroll/, "scroll style: a text that fits says so");
  assert.equal(scroll.hiddenWhenFits, 0, "scroll style: hidden while it fits, when set so");
  assert.equal(scroll.iconsOnly.bar, true, "scroll style: icons only");
  assert.equal(scroll.iconsOnly.names.length, 3);
};
