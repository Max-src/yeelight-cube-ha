import assert from "node:assert/strict";
import test from "node:test";
import { GradientPreviewStore } from "../custom_components/yeelight_cube/www/gradient-preview-store.js";

test("a preview request asked while one is on its way is sent after it, once", async () => {
  const calls = [];
  let release;
  const connection = {
    subscribeMessage: () => Promise.resolve(() => {}),
    sendMessagePromise: (message) => {
      calls.push(message.entity_id);
      // The first request is slow: two more changes are asked meanwhile.
      return calls.length === 1 ? new Promise((resolve) => (release = resolve)) : Promise.resolve();
    },
  };
  const store = new GradientPreviewStore(connection);
  store.subscribe("light.a", () => {});
  const hass = { connection };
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

test("the previews follow a scrolling text's steps while a card listens", async () => {
  const subscriptions = [];
  let unsubscribed = 0;
  const store = new GradientPreviewStore({
    subscribeMessage(callback, message) {
      subscriptions.push({ callback, message });
      return Promise.resolve(() => unsubscribed++);
    },
  });
  let updates = 0;
  const remove = store.subscribe("light.a", () => updates++);
  const again = store.subscribe("light.a", () => {});
  assert.deepEqual(subscriptions.map((sub) => sub.message), [{ type: "yeelight_cube/text_previews", entity_id: "light.a", modes: true, fonts: true }], "one per lamp");
  // A step: its frames in base64 (R, G, B bytes), unpacked as the event's.
  const step = (red) => ({
    text_previews: {
      entity_id: "light.a", rows: 5, cols: 1, text: "HI",
      previews: { "Solid Color": btoa(String.fromCharCode(red, 0, 0)) },
      font_previews: { basic: btoa(String.fromCharCode(0, red, 0)) },
    },
  });
  subscriptions[0].callback(step(255));
  const data = store.cache("light.a").data;
  assert.deepEqual(data.previews, { "Solid Color": [[255, 0, 0]] });
  assert.deepEqual(data.font_previews, { basic: [[0, 255, 0]] });
  assert.equal(data.text, "HI");
  assert.equal(updates, 1);
  subscriptions[0].callback(step(255));
  assert.equal(updates, 1, "the same step again: nothing new");
  subscriptions[0].callback(step(10));
  assert.equal(updates, 2);
  remove();
  again();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(unsubscribed, 1, "no card left: no more steps");
});
