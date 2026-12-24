// The time as the lamps show it: in Home Assistant's time zone
// (hass.config.time_zone), not the browser's. The lamp's own clock takes its
// UTC offset from Home Assistant (light_native._native_clock_data_bytes), so a
// dashboard opened in another time zone (travelling, a remote laptop) shows
// the hour the lamp shows. The zone is noted from each card's hass
// (card-base.js), as the themes are.

let timeZone = null;
const formatters = new Map(); // zone -> Intl.DateTimeFormat, or null (unknown zone)

/** Home Assistant's time zone, seen by a card (card-base.js `_hassChanged`). */
export function noteTimeZone(hass) {
  const zone = hass?.config?.time_zone;
  if (typeof zone === "string" && zone) timeZone = zone;
}

function formatter(zone) {
  if (!formatters.has(zone)) {
    let format = null;
    try {
      format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      format = null; // a zone this browser does not know: its own time
    }
    formatters.set(zone, format);
  }
  return formatters.get(zone);
}

/**
 * The clock's fields of `date` (now by default) in Home Assistant's time zone
 * (`zone`: noteTimeZone's), or the browser's before one is known or when it
 * does not know the zone: { month (1-12), day, hours (0-23), minutes, seconds }.
 */
export function haClockTime(date = new Date(), zone = timeZone) {
  const format = zone ? formatter(zone) : null;
  if (!format)
    return {
      month: date.getMonth() + 1,
      day: date.getDate(),
      hours: date.getHours(),
      minutes: date.getMinutes(),
      seconds: date.getSeconds(),
    };
  const parts = {};
  for (const { type, value } of format.formatToParts(date)) parts[type] = Number(value);
  return {
    month: parts.month,
    day: parts.day,
    hours: parts.hour % 24,
    minutes: parts.minute,
    seconds: parts.second,
  };
}
