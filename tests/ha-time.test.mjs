import test from "node:test";
import assert from "node:assert/strict";
import { haClockTime, noteTimeZone } from "../custom_components/yeelight_cube/www/ha-time.js";

// 2026-12-18 23:30:05 UTC.
const MOMENT = new Date(Date.UTC(2026, 11, 18, 23, 30, 5));

test("the clock time is Home Assistant's, not the browser's", () => {
  assert.deepEqual(haClockTime(MOMENT, "UTC"), { month: 12, day: 18, hours: 23, minutes: 30, seconds: 5 });
  // Paris is UTC+1 in December: past midnight, the next day.
  assert.deepEqual(haClockTime(MOMENT, "Europe/Paris"), { month: 12, day: 19, hours: 0, minutes: 30, seconds: 5 });
  // Half-hour zones too (India, UTC+5:30).
  assert.deepEqual(haClockTime(MOMENT, "Asia/Kolkata"), { month: 12, day: 19, hours: 5, minutes: 0, seconds: 5 });
});

test("the zone is taken from hass, and the browser's time without a known one", () => {
  const local = {
    month: MOMENT.getMonth() + 1,
    day: MOMENT.getDate(),
    hours: MOMENT.getHours(),
    minutes: MOMENT.getMinutes(),
    seconds: MOMENT.getSeconds(),
  };
  assert.deepEqual(haClockTime(MOMENT, null), local);
  assert.deepEqual(haClockTime(MOMENT, "Not/AZone"), local);
  noteTimeZone({ config: { time_zone: "America/New_York" } });
  assert.equal(haClockTime(MOMENT).hours, 18);
  noteTimeZone({ config: {} }); // a push without it keeps the known zone
  assert.equal(haClockTime(MOMENT).hours, 18);
});
