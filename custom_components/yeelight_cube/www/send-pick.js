// A pick sent to the lamps, the same way for every control that shows a
// value before the lamp confirms it (pending-value.js): shown at once, held
// while it is sent, then kept until the lamp reports it (or for its
// timeout); a failed command shows the lamp's value again. A newer pick
// that took over (SUPERSEDED: quick successive picks send the latest only)
// keeps its own.
import { SUPERSEDED } from "./card-command-controller.js";

export const PICK_SENT = "sent";
export const PICK_FAILED = "failed";

/**
 * Send `value` (picked) with `send()`, `pending` showing it meanwhile.
 * `shown()`: the control redrawn with the pick (at once); `render()`: the
 * card redrawn once it is sent or failed; `same(a, b)`: whether two values
 * are one (a list of colors: by content); `label`: what failed, logged.
 * Returns PICK_SENT, SUPERSEDED or PICK_FAILED.
 */
export async function sendPick(
  pending,
  value,
  send,
  { shown, render, same = Object.is, label = "a setting" } = {},
) {
  pending.hold(value);
  shown?.();
  try {
    const result = await send();
    // Never sent: the newer pick owns the control.
    if (result === SUPERSEDED) return SUPERSEDED;
    if (same(pending.value, value)) pending.set(value);
    render?.();
    return PICK_SENT;
  } catch (error) {
    console.error(`Error changing ${label}:`, error);
    if (same(pending.value, value)) pending.clear();
    render?.();
    return PICK_FAILED;
  }
}
