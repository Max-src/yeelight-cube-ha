"""The cards' live previews, as websocket subscriptions (to the browser that
asked only; never on the event bus, so every user's cards get them).

``yeelight_cube/stream_frames``: every frame a light's stream sends
(light_studio.add_stream_preview_listener), so the previews show exactly what
the lamp was sent rather than their own drawing of the effect (its own start
and random seeds). Each event is ``{"frame": <base64 of width x 5 R, G, B
bytes>}``: the lamp's frame (device_profile.width: 20, or 5 a module of a Cube
Matrix of more than 4 modules, so 100 to 200 pixels), in lamp order (row 0 at
the bottom), in the colours a preview shows (light_studio.
_publish_stream_frame), before the preview's brightness boost.

``yeelight_cube/text_previews`` (``modes`` / ``fonts``: what the card shows):
the Text card's tiles (every text mode's and font's frame, light_actions_
display.text_previews_payload), at once, then at the steps of a scrolling
text and after ``yeelight_cube/text_previews/refresh`` (a card asks after a
change). Each event is ``{"text_previews": {...}}``: the payload of
preview_gradient_modes's event, its frames (``previews``, ``font_previews``)
each in base64 as above; tiles the subscription already got are not sent
again.

When the light is removed (its config entry reloaded), a last event
``{"ended": true}`` tells the card to subscribe again.
"""
from __future__ import annotations

import base64

import voluptuous as vol  # type: ignore
from homeassistant.components import websocket_api  # type: ignore
from homeassistant.core import HomeAssistant, callback  # type: ignore

from .const import DOMAIN
from .runtime_data import lamp_of


def encode_preview_frame(frame) -> str:
    """A frame as the event carries it."""
    return base64.b64encode(
        bytes(max(0, min(255, int(channel))) for rgb in frame for channel in tuple(rgb)[:3])
    ).decode("ascii")


# The last value of each kind encoded, and its encoding: the cards listening
# to one light get the same frame or payload, encoded once for all of them.
_last_encoded: dict = {}


def _encoded_once(kind: str, value, encode):
    """``encode(value)``, or what it gave for this very ``value`` last time."""
    last = _last_encoded.get(kind)
    if last is not None and last[0] is value:
        return last[1]
    encoded = encode(value)
    _last_encoded[kind] = (value, encoded)
    return encoded


def encode_stream_frame(frame) -> str:
    """A streamed frame as the event carries it (once for every card)."""
    return _encoded_once("stream_frame", frame, encode_preview_frame)


def encode_text_previews(payload: dict) -> dict:
    """text_previews_payload as the event carries it: its frames in base64."""
    return _encoded_once("text_previews", payload, lambda value: {
        **value,
        "previews": {mode: encode_preview_frame(frame) for mode, frame in value["previews"].items()},
        "font_previews": {
            font: encode_preview_frame(frame) for font, frame in value["font_previews"].items()
        },
    })


def _light_for(hass: HomeAssistant, entity_id: str):
    for entry in hass.config_entries.async_entries(DOMAIN):
        light = lamp_of(entry)
        if light is not None and light.entity_id == entity_id:
            return light
    return None


def _subscribe(hass, connection, msg, add_listener, event_of):
    """A subscription to one light: ``add_listener(light, send, ended)``
    registers it (returns what stops it), ``event_of(value)`` the event sent
    for a value (None: nothing to send). Returns the light and its ``send``,
    or None (no such light: the card is told)."""
    light = _light_for(hass, msg["entity_id"])
    if light is None:
        connection.send_error(msg["id"], "not_found", f"No Yeelight Cube light {msg['entity_id']}")
        return

    @callback
    def send(value) -> None:
        event = event_of(value)
        if event is not None:
            connection.send_message(websocket_api.event_message(msg["id"], event))

    @callback
    def ended() -> None:
        # The light was removed (its config entry reloaded): no event comes
        # any more, the card subscribes again (to the light now there). Its
        # unsubscribe still finds the subscription (the stop does nothing).
        connection.send_message(websocket_api.event_message(msg["id"], {"ended": True}))

    connection.subscriptions[msg["id"]] = add_listener(light, send, ended)
    connection.send_result(msg["id"])
    return light, send


@websocket_api.websocket_command({
    vol.Required("type"): "yeelight_cube/stream_frames",
    vol.Required("entity_id"): str,
})
@callback
def ws_stream_frames(hass: HomeAssistant, connection, msg) -> None:
    """Subscribe to a light's streamed frames."""
    _subscribe(
        hass, connection, msg,
        lambda light, send, ended: light.add_stream_preview_listener(send, on_end=ended),
        lambda frame: {"frame": encode_stream_frame(frame)},
    )


@websocket_api.websocket_command({
    vol.Required("type"): "yeelight_cube/text_previews",
    vol.Required("entity_id"): str,
    vol.Optional("modes", default=True): bool,
    vol.Optional("fonts", default=True): bool,
})
@callback
def ws_text_previews(hass: HomeAssistant, connection, msg) -> None:
    """Subscribe to a light's Text card tiles: now, then as they change."""
    last = {"sent": None}

    def event_of(payload):
        encoded = encode_text_previews(payload)
        # The same tiles again (a pause at an end of the bounce, a refresh
        # with nothing new): nothing to send.
        if encoded == last["sent"]:
            return None
        last["sent"] = encoded
        return {"text_previews": encoded}

    subscribed = _subscribe(
        hass, connection, msg,
        lambda light, send, ended: light.add_text_preview_listener(
            send, on_end=ended, modes=msg["modes"], fonts=msg["fonts"],
        ),
        event_of,
    )
    if subscribed is None:
        return
    light, send = subscribed
    # The tiles now, to this card.
    send(light.text_previews_payload(modes=msg["modes"], fonts=msg["fonts"]))


@websocket_api.websocket_command({
    vol.Required("type"): "yeelight_cube/text_previews/refresh",
    vol.Required("entity_id"): str,
})
@callback
def ws_refresh_text_previews(hass: HomeAssistant, connection, msg) -> None:
    """A light's Text card tiles drawn again, to the cards subscribed (sent
    only to those whose tiles changed)."""
    light = _light_for(hass, msg["entity_id"])
    if light is None:
        connection.send_error(msg["id"], "not_found", f"No Yeelight Cube light {msg['entity_id']}")
        return
    light.refresh_text_previews()
    connection.send_result(msg["id"])


def async_register_stream_preview(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_stream_frames)
    websocket_api.async_register_command(hass, ws_text_previews)
    websocket_api.async_register_command(hass, ws_refresh_text_previews)
