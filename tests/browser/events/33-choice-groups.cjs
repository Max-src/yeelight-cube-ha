// Card events check (tests/card-events-browser.cjs): the choice groups (one
// value out of a few) all render through the shared renderChoiceGroup, so
// each takes Tabs or any button style: the Clock card's Content (buttons like
// its other controls by default, tabs when set), the Lamp mounted arrows as
// tabs (the turns stay buttons beside them; a click and the arrow keys send
// the orientation), and the Text card's scroll style as buttons (its icons,
// a pick sent). The editors offer Tabs with every button style, and the tab
// shape only with Tabs.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page, gradient } = t;
  const result = await page.evaluate(async (textTag) => {
    const out = {};
    const original = hass.states["light.a"];
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    hass.states["light.a"] = {
      ...original,
      attributes: { ...original.attributes, content_mode: "Clock", matter: { node_id: 6, commands: "matter" } },
    };
    const content = () => card.shadowRoot.querySelector('[data-clock-control="content"]');

    // The Content choice: tabs by default (as every choice group), set as tabs.
    await mount("yeelight-cube-clock-card", { entity: "light.a" });
    out.defaultContent = {
      radios: content().querySelectorAll("[role=radio]").length,
      tabs: content().querySelectorAll("[role=tab]").length,
    };
    await mount("yeelight-cube-clock-card", { entity: "light.a", content_buttons_style: "tabs", content_tabs_shape: "round" });
    const tabs = [...content().querySelectorAll("[role=tab]")];
    out.contentTabs = {
      tabs: tabs.map((tab) => tab.dataset.value),
      selected: tabs.filter((tab) => tab.getAttribute("aria-selected") === "true").length,
      shape: content().querySelector(".yc-tabs")?.dataset.shape,
      icons: tabs.filter((tab) => tab.querySelector("ha-icon")).length,
    };
    tabs.find((tab) => tab.getAttribute("aria-selected") !== "true").click();
    await settle();
    out.contentSent = calls.find((call) => call.service === "set_clock_style")?.data?.content ?? null;

    // The Lamp mounted arrows as tabs.
    const row = () =>
      [...card.shadowRoot.querySelectorAll("yeelight-mode-controls")]
        .map((controls) => controls.shadowRoot?.querySelector(".device-orientation-row"))
        .find(Boolean);
    await mount("yeelight-cube-clock-card", {
      entity: "light.a",
      orientation_buttons_style: "tabs",
      orientation_buttons: ["left", "up", "right", "down", "clockwise"],
    });
    const arrows = [...row().querySelectorAll("[role=tab]")];
    out.orientation = {
      tabs: arrows.map((tab) => tab.dataset.value),
      selected: arrows.filter((tab) => tab.getAttribute("aria-selected") === "true").length,
      turns: row().querySelectorAll("button[data-value=clockwise]:not([role=tab])").length,
    };
    const other = arrows.find((tab) => tab.getAttribute("aria-selected") !== "true");
    other.click();
    await settle();
    out.orientationClick = calls.filter((call) => call.service === "set_device_orientation").map((call) => call.data.orientation);
    calls.length = 0;
    const focused = row().querySelector('[role=tab][tabindex="0"]');
    focused.focus();
    focused.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
    await settle();
    out.orientationKey = calls.filter((call) => call.service === "set_device_orientation").length;
    hass.states["light.a"] = original;

    // The Text card's scroll style as Pill buttons.
    const light = hass.states["light.a"];
    const saved = hass;
    hass = {
      ...saved,
      states: {
        ...saved.states,
        "light.a": { ...light, attributes: { ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic", custom_text: "I".repeat(15), scroll_style: "bounce" } },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I: [0, 20, 40, 60, 80] }, native: { I: [0, 20, 40, 60, 80] } }, font_metrics: {} } },
      },
    };
    await mount(textTag, { entity: "light.a", text_controls_buttons_style: "pill" });
    const scrollRow = card.shadowRoot.querySelector('[data-text-setting="scroll"]');
    const radios = [...scrollRow.querySelectorAll("[role=radio]")];
    out.scroll = {
      tabs: scrollRow.querySelectorAll("[role=tab]").length,
      radios: radios.map((radio) => radio.dataset.value),
      pill: radios.every((radio) => radio.classList.contains("btn-style-pill")),
      icons: radios.filter((radio) => radio.querySelector("svg")).length,
      checked: radios.find((radio) => radio.getAttribute("aria-checked") === "true")?.dataset.value,
    };
    radios.find((radio) => radio.dataset.value === "loop").click();
    await settle();
    out.scrollSent = calls.find((call) => call.service === "set_scroll_style")?.data?.style ?? null;
    hass = saved;

    // The editors: Tabs with every button style; the tab shape with Tabs only.
    const editorRows = async (tag, config, title) => {
      const editor = await customElements.get(tag).getConfigElement();
      editor.hass = hass;
      editor.setConfig({ type: `custom:${tag}`, ...config });
      document.querySelector("main").replaceChildren(editor);
      await editor.updateComplete;
      for (const header of editor.shadowRoot.querySelectorAll(".editor-card-header")) {
        header.click();
        await editor.updateComplete;
      }
      const box = [...editor.shadowRoot.querySelectorAll(".yc-settings-box")].find(
        (node) => node.querySelector(".yc-settings-box-title")?.textContent.trim() === title,
      );
      const rows = [...(box || editor.shadowRoot).querySelectorAll(".form-row")];
      const choices = (label) =>
        [...(rows.find((row) => row.querySelector("label")?.textContent.trim() === label)?.querySelectorAll("[data-value]") || [])]
          .map((button) => button.dataset.value);
      return { styles: choices("Buttons Style"), shapes: choices("Tab Shape") };
    };
    out.textEditor = await editorRows(textTag, { entity: "light.a" }, "Controls Style");
    out.textEditorButtons = await editorRows(textTag, { entity: "light.a", text_controls_buttons_style: "classic" }, "Controls Style");
    out.clockEditor = await editorRows("yeelight-cube-clock-card", { entity: "light.a", content_buttons_style: "tabs" }, "Content Toggle Style");
    return out;
  }, gradient);

  assert.deepEqual(result.defaultContent, { radios: 0, tabs: 3 }, "Content: tabs by default, like every choice group");
  assert.deepEqual(
    result.contentTabs,
    { tabs: ["time", "time_date", "date"], selected: 1, shape: "round", icons: 3 },
    "Content as round tabs, one selected, with icons",
  );
  assert.ok(result.contentSent, "a Content tab sends set_clock_style");
  assert.deepEqual(result.orientation.tabs, ["left", "up", "right", "down"], "the arrows are the tabs");
  assert.equal(result.orientation.selected, 1, "the lamp's mount is the selected tab");
  assert.equal(result.orientation.turns, 1, "a turn stays a button beside the tabs");
  assert.equal(result.orientationClick.length, 1, "an arrow tab sends set_device_orientation once");
  assert.equal(result.orientationKey, 1, "the arrow keys send it too");
  assert.deepEqual(
    result.scroll,
    { tabs: 0, radios: ["off", "bounce", "loop", "reenter"], pill: true, icons: 4, checked: "bounce" },
    "scroll style as Pill buttons with their icons",
  );
  assert.equal(result.scrollSent, "loop", "a scroll style button sends it");
  const STYLES = ["tabs", "modern", "classic", "outline", "gradient", "icon", "pill"];
  assert.deepEqual(result.textEditor, { styles: STYLES, shapes: ["square", "rounded", "round"] }, "Text editor: Tabs and every button style, the tab shape");
  assert.deepEqual(result.textEditorButtons.shapes, [], "no tab shape for buttons");
  assert.deepEqual(result.clockEditor.styles, STYLES, "Clock editor: the Content toggle's styles");
  console.log("PASS choice groups (shared): Clock Content as buttons or tabs, Lamp mounted arrows as tabs (click, keys; turns beside), Text scroll style as buttons; editors offer Tabs with every button style");
};
