"""How often a lamp that does not answer is looked for at a new address.

A lamp switched off (on a plug, at night) does not answer for hours: its
setup retries and its health check would each scan the network (5 s of an
executor thread) about once a minute, all night, with two log lines each.
One scan schedule per lamp instead, shared by both: the first scan of an
outage at once, then less and less often, at most every 10 minutes (the
network scan every 10 minutes also finds a lamp that moved). The first
scan of an outage is logged; the next ones only at debug level.

No Home Assistant import: its state lives in a plain dict (hass.data).
"""
from __future__ import annotations

import logging
import time

# Between two scans for the same lamp, in seconds: 1, 2 and 5 minutes, then
# every 10 minutes for as long as it does not answer.
SCAN_DELAYS = (60.0, 120.0, 300.0, 600.0)

_KEY = "_rediscovery"


def _state(data: dict, entry_id: str) -> dict:
    return data.setdefault(_KEY, {}).setdefault(entry_id, {"scans": 0, "next": 0.0})


def scan_due(data: dict, entry_id: str, now: float | None = None) -> int | None:
    """The log level of this lamp's next scan when one is due now (INFO for
    the first of an outage, DEBUG after), None when it is not yet: the scan
    is then counted. ``data``: the integration's hass.data dict."""
    now = time.monotonic() if now is None else now
    state = _state(data, entry_id)
    if now < state["next"]:
        return None
    level = logging.INFO if state["scans"] == 0 else logging.DEBUG
    state["next"] = now + SCAN_DELAYS[min(state["scans"], len(SCAN_DELAYS) - 1)]
    state["scans"] += 1
    return level


def lamp_answers(data: dict, entry_id: str) -> None:
    """The lamp answered: its next outage starts with a scan at once."""
    data.get(_KEY, {}).pop(entry_id, None)
