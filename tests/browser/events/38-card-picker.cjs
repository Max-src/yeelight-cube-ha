// Card events check (tests/card-events-browser.cjs): the card picker's
// entries (window.customCards): one name pattern, "Yeelight Cube <Name>",
// and a documentation link to the card's section of the README.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

module.exports = async (t) => {
  const { page } = t;
  const cards = await page.evaluate(() =>
    (window.customCards || [])
      .filter((entry) => entry.type.startsWith("yeelight-cube-"))
      .map(({ type, name, documentationURL }) => ({ type, name, documentationURL })),
  );
  const readme = fs.readFileSync(path.join(__dirname, "..", "..", "..", "README.md"), "utf8");
  assert.ok(cards.length >= 7, `every card in the picker: ${cards.map((card) => card.type)}`);
  for (const { type, name, documentationURL } of cards) {
    assert.match(name, /^Yeelight Cube [A-Z]/, `${type}: ${name}`);
    assert.doesNotMatch(name, /Card$/, `${type}: ${name}`);
    const [base, anchor] = String(documentationURL).split("#");
    assert.equal(base, "https://github.com/Max-src/yeelight-cube-ha", type);
    assert.ok(anchor && readme.includes(`<a id="${anchor}"></a>`), `${type}: README section #${anchor}`);
  }
  assert.equal(new Set(cards.map((card) => card.name)).size, cards.length, "one name each");
  console.log(
    `PASS card picker: ${cards.length} cards named "Yeelight Cube <Name>", each linked to its README section`,
  );
};
