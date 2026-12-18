// Card events check (tests/card-events-browser.cjs): the Native Effects
// editor renders again only when what it shows from hass changes (its
// _hassInputs, editor_ui_utils.js set hass): not for another entity, nor
// for its lamp's matrix_colors; its lamp's attributes and the services do,
// and the preset manager inside then gets the new hass.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page } = t;
  const result = await page.evaluate(async () => {
    await import("/custom_components/yeelight_cube/www/yeelight-cube-native-effects-card-editor.js");
    const editor = document.createElement("yeelight-cube-native-effects-card-editor");
    editor.setConfig({ target_entities: ["light.a"] });
    editor.hass = hass;
    document.querySelector("main").replaceChildren(editor);
    await editor.updateComplete;
    let renders = 0;
    const render = editor.render;
    editor.render = function () {
      renders += 1;
      return render.call(this);
    };
    const push = async (next) => {
      const before = renders;
      editor.hass = next;
      await editor.updateComplete;
      return renders - before;
    };
    const light = hass.states["light.a"];
    const withLamp = (attributes) => ({
      ...hass,
      states: { ...hass.states, "light.a": { ...light, attributes: { ...light.attributes, ...attributes } } },
    });
    const out = {};
    out.other = await push({
      ...hass,
      states: { ...hass.states, "sensor.weather": { state: "sunny", attributes: {} } },
    });
    out.matrix = await push(withLamp({ matrix_colors: new Array(100).fill([9, 9, 9]) }));
    const lampChanged = withLamp({ native_effect: "Other" });
    out.lamp = await push(lampChanged);
    out.managerHass =
      editor.shadowRoot.querySelector("yeelight-clock-preset-manager")?.hass === lampChanged;
    out.services = await push({ ...lampChanged, services: { yeelight_cube: { save_clock_preset: {} } } });
    out.hassRead = editor.hass === editor._hass;
    editor.remove();
    return out;
  });
  assert.deepEqual(result, {
    other: 0,
    matrix: 0,
    lamp: 1,
    managerHass: true,
    services: 1,
    hassRead: true,
  });
  console.log(
    "PASS Native Effects editor: renders again for its lamp and the services, not for other entities or the live matrix",
  );
};
