// Card events check (tests/card-events-browser.cjs): the animate_previews
// option (preview-animation.js previewsPaused) of the Native Effects, Clock
// and Lamp Preview cards: on (the default), their previews move; off, the
// lamp preview, the gallery's tiles and the favourites hold still; their
// editors switch it in Global Settings.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page } = t;
  const CARDS = {
    "yeelight-cube-native-effects-card": "Native Effect",
    "yeelight-cube-clock-card": "Clock",
    "yeelight-cube-lamp-preview-card": "Native Effect",
  };
  for (const [tag, mode] of Object.entries(CARDS)) {
    const result = await page.evaluate(
      async ({ tag, mode }) => {
        const original = hass.states["light.a"];
        hass.states["light.a"] = {
          ...original,
          attributes: {
            ...original.attributes,
            content_mode: mode,
            native_effect: "Rainbow",
            native_effect_speed: 200,
            clock_style: "Rainbow",
            clock_content: "time",
            clock_colon_blink: false,
            display_frozen: false,
          },
        };
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        // A preview's picture: its canvas (a tile that changes 25 times a
        // second) or its cells.
        const look = (node) =>
          [...node.querySelectorAll("canvas")].map((canvas) => canvas.toDataURL()).join() +
          [...node.querySelectorAll(".gallery-matrix-preview > *, .lamp-dot")]
            .map((cell) => cell.style.background)
            .join();
        const previews = () => {
          const root = card.shadowRoot;
          const favourites = [...root.querySelectorAll("yeelight-mode-controls")].flatMap((controls) => [
            ...(controls.shadowRoot?.querySelectorAll("[data-preview]") ?? []),
          ]);
          return {
            lamp: [...root.querySelectorAll(".current-matrix, [data-clock-preview], .lamp-preview-css")],
            gallery: [...root.querySelectorAll('yc-collection-gallery [data-mode="Rainbow"]')],
            favourites,
          };
        };
        const moving = async (config) => {
          await mount(tag, {
            entity: "light.a",
            show_gallery: true,
            style_selector_style: "preview-grid",
            show_favourites: true,
            // One tile: everything stays on screen (off screen, none moves).
            visible_effects: ["Rainbow"],
            visible_styles: ["Rainbow"],
            ...config,
          });
          card._controls?.save?.([{ key: "Rainbow" }]);
          card.requestUpdate();
          await card.updateComplete;
          await wait(150);
          const looks = () =>
            Object.fromEntries(
              Object.entries(previews()).map(([kind, nodes]) => [kind, nodes.map(look).join("|")]),
            );
          // Several looks over more than a paused loop's interval, within one
          // minute (a clock's digits follow the time).
          const left = 60000 - (Date.now() % 60000);
          if (left < 1500) await wait(left + 700);
          const seen = [];
          for (let i = 0; i < 6; i += 1) {
            seen.push(looks());
            await wait(130);
          }
          return Object.fromEntries(
            Object.keys(seen[0])
              .filter((kind) => seen[0][kind])
              .map((kind) => [kind, new Set(seen.map((shown) => shown[kind])).size > 1]),
          );
        };
        const out = { on: await moving({}), off: await moving({ animate_previews: false }) };
        const editor = await customElements.get(tag).getConfigElement();
        editor.hass = hass;
        editor.setConfig({ type: `custom:${tag}`, entity: "light.a" });
        document.querySelector("main").replaceChildren(editor);
        await editor.updateComplete;
        const changes = [];
        editor.addEventListener("config-changed", (event) => changes.push(event.detail.config));
        const toggle = editor.shadowRoot.querySelector("#animate_previews");
        out.editor = [toggle?.checked];
        toggle.checked = false;
        toggle.dispatchEvent(new Event("change"));
        out.editor.push(changes.at(-1)?.animate_previews);
        hass.states["light.a"] = original;
        return out;
      },
      { tag, mode },
    );
    const kinds = Object.keys(result.on);
    assert.ok(kinds.includes("lamp"), `${tag}: the lamp preview is drawn`);
    if (tag !== "yeelight-cube-lamp-preview-card")
      assert.deepEqual(kinds, ["lamp", "gallery", "favourites"], `${tag}: gallery and favourites drawn`);
    for (const kind of kinds) {
      assert.equal(result.on[kind], true, `${tag}: the ${kind} preview moves by default`);
      assert.equal(result.off[kind], false, `${tag}: the ${kind} preview holds still`);
    }
    assert.deepEqual(result.editor, [true, false], `${tag}: the editor's Animate Previews`);
  }
  console.log("PASS Animate Previews: on, the previews move; off, the lamp preview, gallery and favourites hold still; in three editors");
};
