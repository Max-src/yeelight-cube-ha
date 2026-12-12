"""The listeners of a light's previews: the cards' websocket subscriptions
(stream_preview_ws) to its streamed frames (light_studio) and to its Text
card tiles (light_actions_display). One set per kind, made when the first
listener comes; ``light_preview_listeners`` keeps it on the light and drops
every listener when the light is removed (its config entry reloaded), telling
each (its ``on_end``) so the card subscribes again, to the light now there.
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

_LOGGER = logging.getLogger(__name__)


class PreviewListeners:
    """Listeners, each with its options and what tells it the light is gone."""

    def __init__(self, label: str) -> None:
        self._label = label
        self._listeners: dict[Callable, tuple[Callable | None, dict]] = {}

    def __bool__(self) -> bool:
        return bool(self._listeners)

    def __len__(self) -> int:
        return len(self._listeners)

    def add(self, listener: Callable, on_end: Callable | None = None, **options: Any) -> Callable[[], None]:
        """``listener`` added (with its options); returns what stops it."""
        self._listeners[listener] = (on_end, options)

        def stop() -> None:
            self._listeners.pop(listener, None)

        return stop

    def options(self) -> list[dict]:
        """Each listener's options."""
        return [options for _, options in self._listeners.values()]

    def notify(self, value: Any) -> None:
        """``value`` to every listener; one failing never stops the others
        (nor what sends: a scroll, a stream)."""
        for listener in tuple(self._listeners):
            try:
                listener(value)
            except Exception:  # noqa: BLE001 -- a preview never stops what sends
                _LOGGER.debug("[PREVIEW] A %s listener failed", self._label, exc_info=True)

    def end(self) -> None:
        """The light is removed: every listener dropped, and told."""
        for listener, (on_end, _) in tuple(self._listeners.items()):
            self._listeners.pop(listener, None)
            if on_end is None:
                continue
            try:
                on_end()
            except Exception:  # noqa: BLE001 -- one preview never stops the removal
                _LOGGER.debug("[PREVIEW] A %s listener's end failed", self._label, exc_info=True)


def light_preview_listeners(light, kind: str) -> PreviewListeners:
    """The light's listeners of ``kind`` ("stream", "text"), made with the
    first one; dropped (and told) when the light is removed. A light added
    again registers this again with its next listener."""
    key = f"_{kind}_preview_listeners"
    listeners = light.__dict__.get(key)
    if listeners is None:
        listeners = light.__dict__[key] = PreviewListeners(kind)
    flag = f"_{kind}_preview_ends_on_remove"
    if not light.__dict__.get(flag):
        light.__dict__[flag] = True

        def end() -> None:
            light.__dict__[flag] = False
            listeners.end()

        light.async_on_remove(end)
    return listeners


def existing_preview_listeners(light, kind: str) -> PreviewListeners | None:
    """The light's listeners of ``kind`` when it has any (none made)."""
    listeners = light.__dict__.get(f"_{kind}_preview_listeners")
    return listeners if listeners else None
