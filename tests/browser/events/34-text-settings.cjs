// Card events check (tests/card-events-browser.cjs): the Text card's text
// settings (text-settings.js), each a shared choice group: the alignment
// (sent with set_alignment; dimmed with a line while the text scrolls, or
// hidden then), the scrolling (Off sends set_scroll enabled false; a style
// while off sends the style and turns it back on) and the scroll speed (its
// interval sent with set_scroll; none chosen for another interval; dimmed
// while scrolling is off). Each can be hidden from the editor.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page, gradient } = t;
  const result = await page.evaluate(async (tag) => {
    const saved = hass;
    const light = hass.states["light.a"];
    const I = [0, 20, 40, 60, 80];
    const lamp = (attributes) => ({
      ...saved,
      states: {
        ...saved.states,
        "light.a": {
          ...light,
          attributes: {
            ...light.attributes, content_mode: "Matrix", mode: "Solid Color", font: "basic",
            alignment: "center", scroll_enabled: true, scroll_style: "bounce", scroll_speed: 0.2, ...attributes,
          },
        },
        "sensor.font_characters": { state: "ok", attributes: { font_maps: { basic: { I }, native: { I } }, font_metrics: {} } },
      },
      callService: saved.callService,
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const out = {};
    hass = lamp({ custom_text: "II" });
    await mount(tag, { entity: "light.a" });
    const root = card.shadowRoot;
    const row = (name) => root.querySelector(`[data-text-setting="${name}"]`);
    const tabs = (name) => [...(row(name)?.querySelectorAll("[role=tab]") || [])];
    const active = (name) => tabs(name).find((tab) => tab.getAttribute("aria-selected") === "true")?.dataset.value ?? null;
    const look = (name) => ({
      active: active(name),
      idle: row(name)?.classList.contains("gc-scroll-idle") ?? null,
      // No line under a row (the dimming says it).
      note: row(name)?.querySelector(".gc-scroll-hint, .hint")?.textContent ?? null,
    });
    const sent = (service) => calls.filter((call) => call.service === service).map((call) => call.data);

    // A text that fits: the alignment applies, the scroll rows are dimmed.
    out.fits = {
      order: [...root.querySelectorAll("[data-text-setting]")].map((node) => node.dataset.textSetting),
      alignment: look("alignment"),
      scroll: look("scroll"),
      speed: look("speed"),
    };
    tabs("alignment").find((tab) => tab.dataset.value === "right").click();
    await settle();
    out.alignmentSent = sent("set_alignment");
    out.alignmentShown = active("alignment");

    // A text that scrolls: the alignment is dimmed, with its line.
    card.hass = lamp({ custom_text: "I".repeat(15), alignment: "right" });
    await settle();
    out.scrolls = { alignment: look("alignment"), scroll: look("scroll"), speed: look("speed") };
    // Hidden while it does not apply, when set so (one switch for the three).
    card.setConfig({ ...card.config, text_controls_hide_idle: true });
    await settle();
    out.alignmentHidden = !row("alignment");
    card.setConfig({ ...card.config, text_controls_hide_idle: false });
    await settle();

    // Off, then a style back on.
    calls.length = 0;
    tabs("scroll").find((tab) => tab.dataset.value === "off").click();
    await settle();
    out.offSent = sent("set_scroll");
    card.hass = lamp({ custom_text: "I".repeat(15), alignment: "right", scroll_enabled: false });
    await settle();
    out.off = { scroll: look("scroll"), speed: look("speed"), alignment: !!row("alignment") };
    calls.length = 0;
    tabs("scroll").find((tab) => tab.dataset.value === "loop").click();
    await settle();
    out.onSent = calls.filter((call) => ["set_scroll", "set_scroll_style"].includes(call.service)).map((call) => [call.service, call.data.style ?? call.data.enabled]);

    // The speed: its interval; another interval (set on the lamp's entity) chooses none.
    card.hass = lamp({ custom_text: "I".repeat(15), scroll_style: "loop" });
    await settle();
    calls.length = 0;
    tabs("speed").find((tab) => tab.dataset.value === "fast").click();
    await settle();
    out.speedSent = sent("set_scroll");
    card.hass = lamp({ custom_text: "I".repeat(15), scroll_speed: 0.35 });
    await settle();
    out.otherSpeed = active("speed");

    // A text that fits, hiding what does not apply: the alignment alone;
    // an earlier card's "shown when it scrolls" does the same.
    card.hass = lamp({ custom_text: "II" });
    card.setConfig({ ...card.config, text_controls_hide_idle: true });
    await settle();
    out.fitsHidden = [...root.querySelectorAll("[data-text-setting]")].map((node) => node.dataset.textSetting);
    card.setConfig({ ...card.config, text_controls_hide_idle: undefined, scroll_style_visibility: "scrolling" });
    await settle();
    out.earlierHidden = [...root.querySelectorAll("[data-text-setting]")].map((node) => node.dataset.textSetting);
    card.setConfig({ ...card.config, scroll_style_visibility: undefined });
    await settle();

    // The lamp's own answer (text_scrolls: a Cube Matrix's Matrix modules
    // only) over the card's measure of its text.
    card.hass = lamp({ custom_text: "II", text_scrolls: true });
    await settle();
    out.lampSays = { alignment: look("alignment").idle, scroll: look("scroll").idle };

    // A text being typed: measured on the columns the lamp gives a text
    // (text_columns: 15 on a Cube Matrix of 3 blocks, 40 on 8).
    out.typed = {};
    for (const columns of [undefined, 15, 20, 40]) {
      card.hass = lamp({ custom_text: "II", text_scrolls: false, text_columns: columns });
      card._textDraft = "I".repeat(9); // 17 columns
      card.requestUpdate();
      await settle();
      out.typed[columns ?? "none"] = look("alignment").idle;
    }
    card._textDraft = null;

    // Compact: the three in one row, icons only.
    card.hass = lamp({ custom_text: "I".repeat(15) });
    card.setConfig({ ...card.config, text_controls_layout: "compact", text_controls_buttons_content_mode: "icon_text" });
    await settle();
    out.compact = {
      row: !!root.querySelector(".gc-text-settings.gc-text-compact"),
      iconsOnly: root.querySelectorAll(".gc-text-compact .yc-tabs-icons-only").length,
    };
    card.setConfig({ ...card.config, text_controls_layout: undefined, text_controls_buttons_content_mode: undefined });
    await settle();

    // Each hidden from the editor's switches.
    card.setConfig({ ...card.config, show_alignment: false, show_scroll_style: false, show_scroll_speed: false });
    await settle();
    out.allHidden = root.querySelectorAll("[data-text-setting]").length;

    // The editor's Text Controls section: a switch per control, one to hide
    // what does not apply, the layout, and their style.
    const editor = await customElements.get(tag).getConfigElement();
    editor.hass = hass;
    const editorLook = async (config) => {
      editor.setConfig({ type: `custom:${tag}`, entity: "light.a", ...config });
      document.querySelector("main").replaceChildren(editor);
      await editor.updateComplete;
      // A collapsed section's body is still rendered (inert).
      const section = [...editor.shadowRoot.querySelectorAll(".editor-card")]
        .find((node) => node.querySelector(".editor-card-header")?.textContent.trim().startsWith("Text Controls"));
      return {
        toggles: [...section.querySelectorAll(".toggle-label")].map((label) => label.textContent.trim()),
        boxes: [...section.querySelectorAll(".yc-settings-box-title")].map((title) => title.textContent.trim()),
        rows: [...section.querySelectorAll(".form-row > label")].map((label) => label.textContent.trim()),
      };
    };
    out.editorAll = await editorLook({});
    out.editorCompact = await editorLook({ text_controls_layout: "compact" });
    out.editorNone = await editorLook({ show_alignment: false, show_scroll_style: false, show_scroll_speed: false });
    hass = saved;
    return out;
  }, gradient);

  assert.deepEqual(result.fits.order, ["alignment", "scroll", "speed"]);
  assert.deepEqual(result.fits.alignment, { active: "center", idle: false, note: null }, "alignment: the lamp's, applies to a text that fits");
  assert.deepEqual(result.fits.scroll, { active: "bounce", idle: true, note: null }, "scrolling: dimmed while the text fits");
  assert.deepEqual(result.fits.speed, { active: "normal", idle: true, note: null }, "speed: dimmed, no line");
  assert.deepEqual(result.alignmentSent.map((data) => data.alignment), ["right"], "alignment: sent");
  assert.equal(result.alignmentShown, "right", "alignment: a pick shows at once");
  assert.equal(result.scrolls.alignment.idle, true, "alignment: dimmed while the text scrolls");
  assert.equal(result.scrolls.alignment.note, null, "alignment: no line while dimmed");
  assert.deepEqual([result.scrolls.scroll.idle, result.scrolls.speed.idle], [false, false], "scroll rows apply while it scrolls");
  assert.equal(result.alignmentHidden, true, "alignment: hidden while it scrolls, when set so");
  assert.deepEqual(result.offSent.map((data) => data.enabled), [false], "Off: set_scroll enabled false");
  assert.equal(result.off.scroll.active, "off", "Off shows while the lamp does not scroll");
  assert.deepEqual([result.off.speed.idle, result.off.speed.note], [true, null], "speed: dimmed while off, no line");
  assert.equal(result.off.alignment, true, "a wide text not scrolling: the alignment applies");
  assert.deepEqual(result.onSent, [["set_scroll_style", "loop"], ["set_scroll", true]], "a style while off: the style, scrolling back on");
  assert.deepEqual(result.speedSent.map((data) => data.interval), [0.1], "speed: its interval sent");
  assert.equal(result.otherSpeed, null, "another interval: no speed chosen");
  assert.deepEqual(result.fitsHidden, ["alignment"], "hide what does not apply: a text that fits, the alignment alone");
  assert.deepEqual(result.earlierHidden, ["alignment"], "an earlier card's \"shown when it scrolls\": the same");
  assert.deepEqual(
    result.typed,
    { none: false, 15: true, 20: false, 40: false },
    "a text being typed scrolls on the columns the lamp gives a text",
  );
  assert.deepEqual(result.lampSays, { alignment: true, scroll: false }, "the lamp says its text scrolls: so it does");
  assert.deepEqual(result.compact, { row: true, iconsOnly: 3 }, "compact: one row, icons only");
  assert.equal(result.allHidden, 0, "each hidden by its switch");
  assert.deepEqual(
    result.editorAll.toggles,
    ["Show Alignment", "Show Scrolling", "Show Scroll Speed", "Hide Controls That Don't Apply Now"],
    "editor: a switch per control, one to hide what does not apply",
  );
  assert.deepEqual(result.editorAll.boxes, ["Controls Style"], "editor: one style for the three");
  assert.ok(result.editorAll.rows.includes("Layout") && result.editorAll.rows.includes("Content Mode"));
  assert.ok(!result.editorCompact.rows.includes("Content Mode"), "editor: compact is icons only");
  assert.deepEqual([result.editorNone.toggles.length, result.editorNone.boxes], [3, []], "editor: nothing more with no control");
  console.log("PASS Text card text settings: alignment (sent, dimmed or hidden while the text scrolls), scrolling Off or a style (turned back on), speed (interval sent, none for another interval, dimmed while off), one switch hides what does not apply, compact row, each hidden by its switch; editor Text Controls section");
};
