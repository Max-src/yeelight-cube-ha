import assert from "node:assert/strict";
import test from "node:test";
import { GradientPreviewStore } from "../custom_components/yeelight_cube/www/gradient-preview-store.js";

test("a preview request asked while one is on its way is sent after it, once", async () => {
  const store = new GradientPreviewStore({ subscribeEvents: async () => () => {} });
  store.subscribe("light.a", () => {});
  const calls = [];
  let release;
  const hass = {
    callService: (domain, service, data) => {
      calls.push(data.entity_id);
      // The first request is slow: two more changes are asked meanwhile.
      return calls.length === 1 ? new Promise((resolve) => (release = resolve)) : Promise.resolve();
    },
  };
  const first = store.request(hass, "light.a");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const second = store.request(hass, "light.a");
  const third = store.request(hass, "light.a");
  assert.equal(second, third, "the changes asked meanwhile share one follow-up request");
  assert.equal(calls.length, 1);
  release();
  await first;
  await second;
  assert.deepEqual(calls, ["light.a", "light.a"], "the follow-up is sent once the first is done");
  await store.request(hass, "light.a");
  assert.equal(calls.length, 3, "a later request is sent at once");
});
