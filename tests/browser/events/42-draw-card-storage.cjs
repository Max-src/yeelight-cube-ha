// Card events check (tests/card-events-browser.cjs): the Draw card keeps one
// drawing per lamp in the browser (a Cube Lite's and a Cube Matrix's cards
// on one page), hands over the drawing all cards shared before, fills from
// the cell tapped, saves once per Save, and says when an image can't be read.
const assert = require("node:assert/strict");

module.exports = async (t) => {
  const { page } = t;
  const result = await page.evaluate(async () => {
    const previous = hass;
    const SHARED = "yeelight_cube_matrix";
    const clearDrawings = () => {
      for (const key of Object.keys(localStorage))
        if (key.startsWith(SHARED) || key === "yeelight_cube_draw_lamps") localStorage.removeItem(key);
    };
    const wide = {
      state: "on",
      attributes: {
        ...previous.states["light.a"].attributes,
        matrix_module_list: new Array(8).fill("matrix"),
        matrix_columns: 40,
        matrix_colors: new Array(200).fill([0, 0, 0]),
      },
    };
    hass = { ...previous, states: { ...previous.states, "light.wide": wide } };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const make = (entity) => {
      const node = document.createElement("yeelight-cube-draw-card");
      node.setConfig({ entity, show_pixelart_section: false, show_colors_section: false });
      node.hass = hass;
      return node;
    };
    const lit = (matrix) =>
      matrix.map((color, idx) => (color.toLowerCase() !== "#000000" ? idx : -1)).filter((idx) => idx >= 0);
    const out = {};

    // The drawing all cards shared before: 20 wide, its first cell red.
    clearDrawings();
    const shared = new Array(100).fill("#000000");
    shared[0] = "#ff0000";
    localStorage.setItem(SHARED, JSON.stringify(shared));
    // The Cube Matrix's card first: it leaves a 20-wide drawing to the Lite's.
    const matrixCard = make("light.wide");
    const liteCard = make("light.a");
    document.querySelector("main").replaceChildren(matrixCard, liteCard);
    await Promise.all([matrixCard.updateComplete, liteCard.updateComplete]);
    await wait(50);
    out.handedOver = {
      lite: lit(liteCard.matrix),
      matrix: [matrixCard.matrix.length, lit(matrixCard.matrix)],
      sharedLeft: localStorage.getItem(SHARED) !== null,
    };
    // Drawing on the Cube Matrix's card leaves the Lite's drawing alone.
    matrixCard.selectedColor = "#00ff00";
    matrixCard._setPixel(39);
    liteCard._setPixel(1);
    await wait(400); // the batched write
    out.ownDrawings = {
      lite: JSON.parse(localStorage.getItem(`${SHARED}:light.a`)).length,
      matrix: lit(JSON.parse(localStorage.getItem(`${SHARED}:light.wide`))),
    };
    // A new Lite card reads its own, uncropped.
    const again = make("light.a");
    document.querySelector("main").replaceChildren(again);
    await again.updateComplete;
    out.reloaded = [again.matrix.length, lit(again.matrix)];
    // Another lamp picked in the editor: its drawing, and back.
    again.setConfig({ entity: "light.wide", show_pixelart_section: false });
    await again.updateComplete;
    out.switched = [again.matrix.length, lit(again.matrix), again._matrixHistory.length];
    again.setConfig({ entity: "light.a", show_pixelart_section: false });
    await again.updateComplete;
    out.switchedBack = lit(again.matrix);

    // The view (Rotate) is each lamp's own too.
    const turned = make("light.wide");
    const straight = make("light.a");
    document.querySelector("main").replaceChildren(turned, straight);
    turned._setDrawingVertical(true);
    straight._setDrawingVertical(false);
    turned.setConfig({ entity: "light.a", show_pixelart_section: false });
    await turned.updateComplete;
    const other = turned._drawingVertical();
    turned.setConfig({ entity: "light.wide", show_pixelart_section: false });
    await turned.updateComplete;
    out.views = [other, turned._drawingVertical()];

    // The lamp renamed in Home Assistant (another entity id, the same
    // device): its drawing and view follow, on every card that shows it.
    const known = hass;
    const named = (id) => ({ ...known.entities, [id]: { entity_id: id, device_id: "device-wide" } });
    hass = { ...known, entities: named("light.wide") };
    const oldName = make("light.wide");
    document.querySelector("main").replaceChildren(oldName);
    await oldName.updateComplete;
    const { "light.wide": lamp, ...others } = known.states;
    hass = { ...known, states: { ...others, "light.desk": lamp }, entities: named("light.desk") };
    const renamed = [make("light.desk"), make("light.desk")];
    document.querySelector("main").replaceChildren(...renamed);
    await Promise.all(renamed.map((node) => node.updateComplete));
    out.renamed = renamed.map((node) => [lit(node.matrix), node._drawingVertical()]);
    hass = known;

    // No card of its width: a Cube Matrix's card takes it after a while.
    clearDrawings();
    localStorage.setItem(SHARED, JSON.stringify(shared));
    const alone = make("light.wide");
    document.querySelector("main").replaceChildren(alone);
    await alone.updateComplete;
    const before = lit(alone.matrix);
    await wait(1700);
    await alone.updateComplete;
    out.fallback = {
      before,
      after: [alone.matrix.length, lit(alone.matrix)],
      sharedLeft: localStorage.getItem(SHARED) !== null,
    };
    clearDrawings();
    hass = previous;

    // Area Fill from the cell tapped, with a hover elsewhere before.
    await mount("yeelight-cube-draw-card", { entity: "light.a", show_pixelart_section: false });
    card.matrix = card.matrix.map((_, idx) => (idx % 20 === 0 ? "#ff0000" : "#000000"));
    card.pencilMode = false;
    card.areaFillMode = true;
    card.selectedColor = "#0000ff";
    card.requestUpdate();
    await card.updateComplete;
    const pixels = () => [...card.shadowRoot.querySelectorAll(".matrix .pixel")];
    const view = card._drawingView();
    const cellOf = (idx) => pixels()[view.source.indexOf(idx)];
    cellOf(0).dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await card.updateComplete;
    cellOf(5).click(); // a tap: no mouseover on that cell
    await card.updateComplete;
    out.fill = [card.matrix[0], card.matrix[5], lit(card.matrix).length];
    // No empty tooltip on the cells.
    out.titles = card.shadowRoot.querySelectorAll(".matrix .pixel[title]").length;

    // Clear saves the drawing once.
    let stored = 0;
    const ops = card.matrixOperations;
    ops.saveMatrix = function () {
      stored += 1;
      return Object.getPrototypeOf(this).saveMatrix.call(this);
    };
    card.shadowRoot.querySelector('.action-item[data-action="clear"] button').click();
    await card.updateComplete;
    out.clear = [stored, lit(card.matrix).length];
    delete ops.saveMatrix;

    // Save: busy until the save is done, a double tap saves once.
    let release;
    const saveCalls = [];
    const slow = {
      ...hass,
      callService: async (domain, service, data) => {
        if (service === "save_pixel_art") {
          saveCalls.push(data);
          await new Promise((resolve) => (release = resolve));
        }
      },
    };
    card.hass = slow;
    const saveButton = () => card.shadowRoot.querySelector('.action-item[data-action="save"] button');
    saveButton().click();
    saveButton().click();
    await card.updateComplete;
    await wait(20);
    out.saving = [saveCalls.length, saveButton().disabled, saveButton().getAttribute("aria-busy")];
    release();
    await wait(50);
    await card.updateComplete;
    out.saved = [saveButton().disabled, saveButton().getAttribute("aria-busy")];
    // A failed save gives the button back too.
    card.hass = {
      ...hass,
      callService: async () => {
        throw new Error("refused");
      },
    };
    const notices = [];
    const listen = (event) => notices.push(event.detail.message);
    window.addEventListener("hass-notification", listen);
    saveButton().click();
    await wait(50);
    await card.updateComplete;
    out.failed = [saveButton().disabled, notices.length];
    // Saved, then the gallery's sensor not refreshed: not a failed save.
    notices.length = 0;
    const steps = [];
    card.config = { ...card.config, pixelart_sensor: "sensor.pixel" };
    card.hass = {
      ...hass,
      callService: async (domain, service) => {
        steps.push(service);
        if (service === "update_entity") throw new Error("refused");
      },
    };
    saveButton().click();
    await wait(50);
    out.refreshFailed = [steps, notices.length];
    card.hass = hass;

    // An image that can't be read: said so; a real one is drawn.
    notices.length = 0;
    const upload = (file) => {
      const input = card.shadowRoot.querySelector('.action-item[data-action="upload"] input[type="file"]');
      const files = new DataTransfer();
      files.items.add(file);
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    upload(new File(["not an image"], "broken.png", { type: "image/png" }));
    await wait(300);
    out.unreadable = notices.slice();
    const canvas = document.createElement("canvas");
    canvas.width = 20;
    canvas.height = 5;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 20, 5);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    notices.length = 0;
    upload(new File([blob], "red.png", { type: "image/png" }));
    await wait(300);
    out.uploaded = [lit(card.matrix).length, notices.length];
    window.removeEventListener("hass-notification", listen);
    card.matrix = card.matrix.map(() => "#000000");
    card._storeDrawing();
    return out;
  });
  assert.deepEqual(
    result.handedOver,
    { lite: [0], matrix: [200, []], sharedLeft: false },
    "draw: the shared drawing goes to the lamp of its width",
  );
  assert.deepEqual(
    result.ownDrawings,
    { lite: 100, matrix: [39] },
    "draw: each lamp's drawing is its own",
  );
  assert.deepEqual(result.reloaded, [100, [0, 1]], "draw: a new card reads its lamp's drawing");
  assert.deepEqual(result.switched, [200, [39], 0], "draw: another lamp picked in the editor");
  assert.deepEqual(result.switchedBack, [0, 1], "draw: back to the first lamp's drawing");
  assert.deepEqual(result.views, [false, true], "draw: each lamp's view is its own");
  assert.deepEqual(
    result.renamed,
    [[[39], true], [[39], true]],
    "draw: a renamed lamp keeps its drawing and view",
  );
  assert.deepEqual(
    result.fallback,
    { before: [], after: [200, [0]], sharedLeft: false },
    "draw: with no card of its width, the shared drawing is taken after a while",
  );
  assert.deepEqual(result.fill, ["#ff0000", "#0000ff", 100], "draw: Area Fill fills from the cell tapped");
  assert.equal(result.titles, 0, "draw: no empty tooltip on the cells");
  assert.deepEqual(result.clear, [1, 0], "draw: Clear saves once");
  assert.deepEqual(result.saving, [1, true, "true"], "draw: Save is busy, a double tap saves once");
  assert.deepEqual(result.saved, [false, "false"], "draw: Save is back once saved");
  assert.deepEqual(result.failed, [false, 1], "draw: Save is back after a failure, which is said");
  assert.deepEqual(
    result.refreshFailed,
    [["save_pixel_art", "update_entity"], 0],
    "draw: a sensor not refreshed is not a failed save",
  );
  assert.deepEqual(
    result.unreadable,
    ['The image "broken.png" could not be read.'],
    "draw: an image that can't be read is said",
  );
  assert.deepEqual(result.uploaded, [100, 0], "draw: an image is drawn");
};
