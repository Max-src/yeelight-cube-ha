"""Previews of a streamed effect show the frame the lamp was sent
(light_studio.streamed_preview_frame, the cameras; stream_preview_ws, the
cards), not their own drawing of the effect with its own start and seeds."""

import base64
import types
import unittest
from unittest.mock import Mock, patch

import fakes
from fakes import FakeEntry, FakeHass, make_light, module, run

fakes.install_stubs()
STUDIO = module("light_studio")
CORE = module("lamp_core")


def streaming_light(effect="Falling Blocks"):
    light = make_light(hass=FakeHass(), entry=FakeEntry())
    light._is_on = True
    light._native_effect = effect
    light._enter_mode("Native Effect")
    light.studio_streaming = lambda: True
    return light


FRAME = [(index, 255 - index, 7) for index in range(100)]


class StreamPreviewTests(unittest.TestCase):
    def test_the_frame_sent_is_the_preview(self):
        light = streaming_light()
        seen = []
        stop = light.add_stream_preview_listener(seen.append)
        light._studio_rendered = (FRAME, False)
        light._publish_stream_frame()
        self.assertEqual(FRAME, light.streamed_preview_frame())
        self.assertEqual([FRAME], seen)
        stop()
        light._publish_stream_frame()
        self.assertEqual(1, len(seen))

    def test_a_lamp_renderer_s_drive_is_shown_as_the_leds_look(self):
        effect = next(iter(STUDIO.LAMP_RENDERED_EFFECTS))
        light = streaming_light(effect)
        light._studio_rendered = (FRAME, True)
        light._publish_stream_frame()
        self.assertEqual([CORE.led_appearance(rgb) for rgb in FRAME], light.streamed_preview_frame())

    def test_none_once_old_or_no_longer_streaming(self):
        light = streaming_light()
        light._studio_rendered = (FRAME, False)
        light._publish_stream_frame()
        at, frame = light._stream_preview
        light._stream_preview = (at - STUDIO.STREAM_PREVIEW_FRESH - 0.1, frame)
        self.assertIsNone(light.streamed_preview_frame())
        light._publish_stream_frame()
        light.studio_streaming = lambda: False
        self.assertIsNone(light.streamed_preview_frame())

    def test_the_cards_get_it_as_base64_rgb(self):
        source = (fakes.ROOT / "stream_preview_ws.py").read_text(encoding="utf-8")
        namespace = {}
        exec(source.split("@websocket_api")[0].split("from .const")[0]
             + "\n" + source[source.index("def encode_preview_frame"):source.index("def _light_for")],
             namespace)
        encoded = namespace["encode_preview_frame"](FRAME)
        self.assertEqual(bytes(channel for rgb in FRAME for channel in rgb), base64.b64decode(encoded))

    def test_a_removed_light_ends_its_subscriptions(self):
        # A config entry reload removes the light and makes a new one: a card
        # still subscribed to the old one is told, so it subscribes again.
        light = streaming_light()
        seen, ended = [], []
        light.add_stream_preview_listener(seen.append, on_end=lambda: ended.append(1))
        light.add_stream_preview_listener(lambda frame: seen.append(frame))
        stop = light.add_stream_preview_listener(lambda frame: None, on_end=lambda: ended.append(2))
        stop()
        # Registered once with the light's removal.
        self.assertEqual(1, len(light.on_remove))
        light.on_remove[0]()
        self.assertEqual([1], ended)
        light._studio_rendered = (FRAME, False)
        light._publish_stream_frame()
        self.assertEqual([], seen)

    def test_the_websocket_subscription_ends_with_the_light(self):
        ws = module("stream_preview_ws")
        light = streaming_light()
        light.entity_id = "light.cube"
        sent = []
        connection = types.SimpleNamespace(
            subscriptions={}, send_result=Mock(), send_error=Mock(), send_message=sent.append)
        with patch.object(ws, "_light_for", lambda hass, entity_id: light),                 patch.object(ws.websocket_api, "event_message", lambda id_, event: (id_, event), create=True):
            ws.ws_stream_frames(None, connection, {"id": 5, "entity_id": "light.cube"})
            connection.send_result.assert_called_once_with(5)
            light._studio_rendered = (FRAME, False)
            light._publish_stream_frame()
            self.assertEqual(5, sent[0][0])
            self.assertIn("frame", sent[0][1])
            light.on_remove[0]()
            self.assertEqual((5, {"ended": True}), sent[-1])
            light._publish_stream_frame()
            self.assertEqual(2, len(sent))
            # The card's unsubscribe afterwards still succeeds.
            connection.subscriptions.pop(5)()



class TextPreviewStepTests(unittest.TestCase):
    """The Text card's tiles (every text mode's and font's frame) follow the
    lamp: sent to the cards subscribed (yeelight_cube/text_previews) at
    once, at the steps of a scrolling text (at most once per
    TEXT_PREVIEW_INTERVAL, the last step always) and when a card asks;
    drawn only while one listens, and only what the cards show."""

    def scrolling_text(self):
        light = make_light(hass=FakeHass(), entry=FakeEntry())
        light.entity_id = "light.cube"
        light._custom_text = "HELLO WORLD AGAIN"
        light._set_scrolling(True)
        light._published_matrix_colors = lambda: FRAME
        return light

    def test_steps_are_sent_at_most_every_interval_and_the_last_always(self):
        display = module("light_display")

        async def scenario():
            light = self.scrolling_text()
            drawn = []
            light.text_previews_payload = lambda modes=True, fonts=True: (
                drawn.append(light._scroll_offset) or {"offset": light._scroll_offset}
            )
            light._publish_frame()
            self.assertEqual([], drawn, "nobody listens: nothing drawn")
            seen = []
            stop = light.add_text_preview_listener(seen.append)
            for offset in (3, 4, 5):
                light._scroll_offset = offset
                light._publish_frame()
            # The first at once; the steps within the interval: the last one
            # when it ends.
            self.assertEqual([{"offset": 3}], seen)
            self.assertIsNotNone(light._text_previews_timer)
            light._text_previews_timer._run()
            self.assertEqual([{"offset": 3}, {"offset": 5}], seen)
            self.assertGreater(display.TEXT_PREVIEW_INTERVAL, 0)
            stop()
            light._text_previews_at = 0
            light._publish_frame()
            self.assertEqual(2, len(seen))

        run(scenario())

    def test_only_what_the_cards_show_is_drawn(self):
        light = self.scrolling_text()
        asked = []
        light.text_previews_payload = lambda modes=True, fonts=True: asked.append((modes, fonts)) or {}
        light.add_text_preview_listener(lambda payload: None, modes=True, fonts=False)
        light.refresh_text_previews()
        light.add_text_preview_listener(lambda payload: None, modes=False, fonts=True)
        light.refresh_text_previews()
        self.assertEqual([(True, False), (True, True)], asked)

    def test_the_payload_is_the_preview_event_s(self):
        source = (fakes.ROOT / "light_services_display.py").read_text(encoding="utf-8")
        handler = source[source.index("async def handle_preview_gradient_modes"):source.index('hass.services.async_register(')]
        self.assertIn("text_previews_payload()", handler)
        payload = (fakes.ROOT / "light_actions_display.py").read_text(encoding="utf-8")
        body = payload[payload.index("def text_previews_payload"):payload.index("def text_previews_for_listeners")]
        for key in ('"previews"', '"font_previews"', '"cols"', '"rows"', "preview_details()"):
            self.assertIn(key, body)

    def websocket(self, light, sent):
        ws = module("stream_preview_ws")
        connection = types.SimpleNamespace(
            subscriptions={}, send_result=Mock(), send_error=Mock(), send_message=sent.append)
        return ws, connection

    def test_the_websocket_sends_the_tiles_at_once_then_new_ones_in_base64(self):
        light = self.scrolling_text()
        tiles = [
            {"entity_id": "light.cube", "previews": {"Solid Color": FRAME}, "font_previews": {"basic": FRAME}, "text": "HI"},
            {"entity_id": "light.cube", "previews": {"Solid Color": FRAME}, "font_previews": {"basic": FRAME}, "text": "HI"},
            {"entity_id": "light.cube", "previews": {"Solid Color": FRAME}, "font_previews": {"basic": FRAME}, "text": "HI"},
            {"entity_id": "light.cube", "previews": {"Solid Color": FRAME[::-1]}, "font_previews": {"basic": FRAME}, "text": "HI"},
        ]
        asked = []

        def payload(modes=True, fonts=True):
            asked.append((modes, fonts))
            return tiles[len(asked) - 1]

        light.text_previews_payload = payload
        sent = []
        ws, connection = self.websocket(light, sent)
        with patch.object(ws, "_light_for", lambda hass, entity_id: light),                 patch.object(ws.websocket_api, "event_message", lambda id_, event: (id_, event), create=True):
            ws.ws_text_previews(None, connection, {"id": 7, "entity_id": "light.cube", "modes": True, "fonts": False})
            connection.send_result.assert_called_once_with(7)
            self.assertEqual(1, len(sent), "the tiles at once")
            self.assertEqual((True, False), asked[0], "only what the card shows")
            first = sent[0][1]["text_previews"]
            self.assertEqual("HI", first["text"])
            self.assertEqual(
                bytes(channel for rgb in FRAME for channel in rgb),
                base64.b64decode(first["previews"]["Solid Color"]),
            )
            # Asked again: the same tiles are not sent; new ones are.
            ws.ws_refresh_text_previews(None, connection, {"id": 8, "entity_id": "light.cube"})
            light._text_previews_at = 0
            light._send_text_previews()
            self.assertEqual(1, len(sent))
            light._text_previews_at = 0
            light._send_text_previews()
            self.assertEqual(2, len(sent))
            light.on_remove[0]()  # the light removed: the card is told
            self.assertEqual((7, {"ended": True}), sent[-1])
            connection.subscriptions.pop(7)()

    def test_the_cards_of_one_light_share_its_encoding(self):
        ws = module("stream_preview_ws")
        payload = {"previews": {"Solid Color": FRAME}, "font_previews": {}}
        self.assertIs(ws.encode_text_previews(payload), ws.encode_text_previews(payload))
        # A streamed frame too: once for every card, again for a new frame.
        frame, copy = list(FRAME), list(FRAME)
        self.assertIs(ws.encode_stream_frame(frame), ws.encode_stream_frame(frame))
        self.assertEqual(ws.encode_stream_frame(frame), ws.encode_stream_frame(copy))
        self.assertEqual(ws.encode_preview_frame(FRAME), ws.encode_stream_frame(copy))

    def test_a_removed_light_ends_them(self):
        light = self.scrolling_text()
        ended = []
        light.add_text_preview_listener(lambda payload: None, on_end=lambda: ended.append(1))
        light.add_text_preview_listener(lambda payload: None)
        self.assertEqual(1, len(light.on_remove))
        light.on_remove[0]()
        self.assertEqual([1], ended)
        self.assertFalse(light._text_preview_listeners)


if __name__ == "__main__":
    unittest.main()
