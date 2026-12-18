import test from "node:test";
import assert from "node:assert/strict";
import {
  ALBUM_PREVIEW_RADIUS,
  inPreviewWindow,
} from "../custom_components/yeelight_cube/www/preview-window.js";

test("the Wheel and the Album draw previews near their centred item only", () => {
  const drawn = (count, centre, radius) =>
    Array.from({ length: count }, (_, index) => index).filter((index) =>
      inPreviewWindow(index, centre, radius),
    );
  // 500 items: a few previews, around the centre, at either end too.
  assert.deepEqual(drawn(500, 250, 4), [246, 247, 248, 249, 250, 251, 252, 253, 254]);
  assert.deepEqual(drawn(500, 0, 4), [0, 1, 2, 3, 4]);
  assert.deepEqual(drawn(500, 499, 4), [495, 496, 497, 498, 499]);
  // A layout that gives no radius draws them all.
  assert.equal(drawn(500, 250, undefined).length, 500);
  assert.equal(drawn(500, 250, null).length, 500);
  // The Album: its cards up to 3 places away show, and the one fading out.
  assert.equal(ALBUM_PREVIEW_RADIUS, 4);
});
