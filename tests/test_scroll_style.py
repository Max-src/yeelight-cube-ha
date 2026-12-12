"""How a text wider than the matrix scrolls (the Text scroll: Style select):
back and forth as before; a loop, always right to left, the text coming
back from the right after a gap (light_render._looped_text_frame); or a
loop after its exit, the text coming back from the right edge once its last
letter has left (light_render._scroll_range, light_display._handle_scroll_step)."""

import sys
import types
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from fakes import make_light, module, run  # noqa: E402

CONST = module("const")
PROFILES = module("device_profile")
RESTORE = module("light_restore")
SELECT = module("select")

LONG_TEXT = "HELLO WORLD 1234"
GAP = CONST.SCROLL_LOOP_GAP
DISPLAY = module("light_display")
SCROLL_HOLD = DISPLAY.SCROLL_HOLD_RECHECK


class _Timer:
    def cancel(self):
        pass


class _Loop:
    """An event loop whose clock moves to each timer's moment when the test
    runs it (offsets)."""

    def __init__(self):
        self.delays = []
        self.now = 0.0
        self.due = 0.0

    def time(self):
        return self.now

    def call_later(self, delay, callback, *args):
        self.delays.append(delay)
        self.due = self.now + delay
        return _Timer()


def scrolling_light(style, profile=None, **state):
    async def apply(*args, **kwargs):
        pass

    loop = _Loop()
    state = {
        "_custom_text": LONG_TEXT, "_mode": "Solid Color", "_scroll_enabled": True,
        "_text_colors": [(255, 0, 0)], "_scroll_style": style, **state,
    }
    light = make_light(
        hass=types.SimpleNamespace(loop=loop), apply=apply, profile=profile,
        _remember_drawing=lambda: None, _create_tracked_task=lambda coro, name=None: coro.close(),
        **state,
    )
    run(light._apply_display_mode_internal())
    return light, loop


def text_width(light):
    return sum(light._char_advance(letter) for letter in light._custom_text) - 1


def lit(light, offset):
    """The columns the text lights at scroll ``offset`` (Solid Color)."""
    frame = light._text_mode_frame(
        "Solid Color", light._custom_text, [(255, 0, 0)], 0, offset, text_width(light),
    )
    width = light._panel_width()
    return {index % width for index, color in enumerate(frame) if color is not None}


def offsets(light, steps):
    seen = []
    loop = light.hass.loop
    for _ in range(steps):
        loop.now = loop.due  # the timer's moment
        light._handle_scroll_step()
        seen.append(light._scroll_offset)
    return seen


class BounceTests(unittest.TestCase):
    def test_bounce_is_the_default_and_unchanged(self):
        self.assertEqual(CONST.SCROLL_BOUNCE, make_light()._scroll_style)
        light, loop = scrolling_light(CONST.SCROLL_BOUNCE)
        last = text_width(light) - 20
        self.assertEqual(last, light._max_scroll_offset)
        seen = offsets(light, last + 2)
        self.assertEqual(list(range(1, last + 1)) + [last - 1, last - 2], seen)
        # It waits at both ends.
        self.assertAlmostEqual(light._scroll_interval * 2, loop.delays[last])

    def test_a_bouncing_text_shows_no_copy(self):
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE)
        # Past its left edge: nothing comes back from the right.
        self.assertEqual(set(), lit(light, -text_width(light)))


class LoopTests(unittest.TestCase):
    def test_it_always_goes_one_way_and_starts_again(self):
        light, loop = scrolling_light(CONST.SCROLL_LOOP)
        period = text_width(light) + GAP
        self.assertEqual(period - 1, light._max_scroll_offset)
        seen = offsets(light, period + 2)
        self.assertEqual(list(range(1, period)) + [0, 1, 2], seen)
        # No wait at either end: every step at the same pace.
        self.assertEqual({light._scroll_interval}, {round(delay, 9) for delay in loop.delays[1:]})

    def test_the_text_comes_back_from_the_right_after_the_gap(self):
        light, _ = scrolling_light(CONST.SCROLL_LOOP)
        width = text_width(light)
        # The last position before the loop starts again shows the text one
        # column right of where it begins: the next step is seamless.
        self.assertEqual({column + 1 for column in lit(light, 0) if column < 19}, lit(light, -(width + GAP - 1)))
        # The text gone past the left edge: its copy is GAP columns in.
        self.assertEqual({column + GAP for column in lit(light, 0) if column + GAP < 20},
                         lit(light, -width))

    def test_a_text_that_fits_does_not_scroll(self):
        light, _ = scrolling_light(CONST.SCROLL_LOOP, _custom_text="HI")
        self.assertEqual(0, light._max_scroll_offset)
        self.assertIsNone(light._scroll_timer)

    def test_on_a_cube_matrix_it_loops_over_its_matrix_modules(self):
        light, _ = scrolling_light(
            CONST.SCROLL_LOOP, profile=PROFILES.cube_matrix_profile(topology="2,2,2,3,1"),
        )
        lanes = light._text_lanes()
        self.assertEqual(15, len(lanes))
        self.assertEqual(text_width(light) + GAP - 1, light._max_scroll_offset)
        light._scroll_offset = light._max_scroll_offset
        run(light._apply_display_mode_internal())
        width = light._panel_width()
        lit_columns = {index % width for index, module in enumerate(light._layout.device_layout)
                       if module.data[0] != "#000000"}
        # The copy coming back: on the Matrix modules only.
        self.assertTrue(lit_columns)
        self.assertLessEqual(lit_columns, set(lanes))


class LoopAfterExitTests(unittest.TestCase):
    def test_it_comes_back_from_the_right_edge_once_the_text_has_left(self):
        light, loop = scrolling_light(CONST.SCROLL_REENTER)
        width = text_width(light)
        self.assertEqual((-19, width), (light._min_scroll_offset, light._max_scroll_offset))
        seen = offsets(light, width + 3)
        # From its beginning, until its last column has left the panel...
        self.assertEqual(list(range(1, width + 1)), seen[:width])
        # ...then its first column on the right edge, and on to the left.
        self.assertEqual([-19, -18, -17], seen[width:])
        # Every step at the same pace.
        self.assertEqual({light._scroll_interval}, {round(delay, 9) for delay in loop.delays[1:]})

    def test_one_empty_frame_then_the_text_enters_alone(self):
        light, _ = scrolling_light(CONST.SCROLL_REENTER)
        width = text_width(light)

        def shown_at(scroll):
            light._scroll_offset = scroll
            return lit(light, light.calculate_text_offset(width, 20))

        # The last letter gone: the panel is empty (no copy after a gap).
        self.assertEqual(set(), shown_at(width))
        self.assertEqual(set(), shown_at(width - 1) - {0})
        # Its first column on the right edge, nothing else.
        self.assertEqual({column + 19 for column in shown_at(0) if column + 19 < 20}, shown_at(-19))
        self.assertLessEqual(shown_at(-19), {19})
        self.assertTrue(shown_at(-19))

    def test_the_lamp_draws_the_text_coming_back(self):
        light, _ = scrolling_light(CONST.SCROLL_REENTER)
        light._scroll_offset = -15
        run(light._apply_display_mode_internal())
        width = light._panel_width()
        lit_columns = {index % width for index, module in enumerate(light._layout.device_layout)
                       if module.data[0] != "#000000"}
        self.assertTrue(lit_columns)
        self.assertTrue(all(column >= 15 for column in lit_columns))
        self.assertEqual(-15, light._scroll_offset)


class ScrollBeatTests(unittest.TestCase):
    """The scroll's frames on one steady beat, nothing between them, and
    none while the lamp cannot take them."""

    def test_a_step_s_frame_keeps_the_beat(self):
        # A step's frame drawn: the timer set by the step is kept, not
        # started again from the frame's end.
        light, loop = scrolling_light(CONST.SCROLL_LOOP)
        light._queue_scroll_frame = lambda: setattr(light, "_scroll_frame_due", True)
        offsets(light, 1)
        timer, scheduled = light._scroll_timer, len(loop.delays)
        loop.now += 0.15  # the frame took its time
        run(light._apply_display_mode_internal())
        self.assertIs(timer, light._scroll_timer)
        self.assertEqual(scheduled, len(loop.delays))

    def test_another_redraw_starts_the_beat_again_from_its_frame(self):
        # A new colour while the text scrolls: its frame goes at once, and
        # the next step a full interval after it (never just after it).
        light, loop = scrolling_light(CONST.SCROLL_LOOP)
        offsets(light, 1)
        light._scroll_frame_due = False  # the step's frame was drawn
        loop.now += 0.11
        run(light._apply_display_mode_internal())
        self.assertAlmostEqual(light._scroll_interval, loop.delays[-1])
        self.assertAlmostEqual(loop.now + light._scroll_interval, loop.due)

    def test_a_late_step_does_not_move_the_beat(self):
        light, loop = scrolling_light(CONST.SCROLL_LOOP)
        offsets(light, 1)
        loop.now = loop.due + 0.05  # the step ran 50 ms late
        light._handle_scroll_step()
        self.assertAlmostEqual(light._scroll_interval - 0.05, loop.delays[-1])

    def test_the_lamp_connection_sends_no_repeat_of_its_own(self):
        light, _ = scrolling_light(CONST.SCROLL_LOOP)
        self.assertTrue(light._lamp_client.scroll_paces_itself)
        light.stop_scroll_timer()
        self.assertFalse(light._lamp_client.scroll_paces_itself)
        self.assertFalse(light._lamp_client.streams_running)

    def test_a_long_pause_gets_the_same_picture_on_equal_beats(self):
        # An Interval of 2.5 s: three beats, the same picture twice then the
        # step, never more than SCROLL_MAX_SILENCE apart.
        light, loop = scrolling_light(CONST.SCROLL_LOOP, _scroll_interval=2.5)
        drawn = []
        light._queue_scroll_frame = lambda: drawn.append(light._scroll_offset)
        seen = offsets(light, 6)
        # The first picture's pause too: twice again, then the step.
        self.assertEqual([0, 0, 1, 1, 1, 2], seen)
        self.assertEqual([0, 0, 1, 1, 1, 2], drawn)
        self.assertTrue(all(abs(delay - 2.5 / 3) < 1e-9 for delay in loop.delays[1:]))

    def test_the_bounce_pause_is_silent_when_short(self):
        # 2 x 0.2 s at each end: under SCROLL_MAX_SILENCE, no repeat.
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE)
        drawn = []
        light._queue_scroll_frame = lambda: drawn.append(light._scroll_offset)
        last = text_width(light) - 20
        offsets(light, last + 1)
        self.assertEqual(list(range(1, last + 1)) + [last - 1], drawn)

    def test_a_fast_interval_moves_more_columns_a_frame_on_a_cube_lite(self):
        # 0.05 s a column: frames 0.2 s apart (never closer on a Cube
        # Lite), each 4 columns further: the same speed.
        light, loop = scrolling_light(CONST.SCROLL_LOOP, _scroll_interval=0.05)
        seen = offsets(light, 3)
        self.assertEqual([4, 8, 12], seen)
        self.assertTrue(all(abs(delay - 0.2) < 1e-9 for delay in loop.delays))
        # 0.15 s: 2 columns every 0.3 s.
        light, loop = scrolling_light(CONST.SCROLL_LOOP, _scroll_interval=0.15)
        self.assertEqual([2, 4], offsets(light, 2))
        self.assertAlmostEqual(0.3, loop.delays[-1])
        self.assertEqual(module("stream_routes").LITE_LAN_GAP, DISPLAY.LITE_LAN_GAP)

    def test_a_bounce_stops_at_its_end_within_a_frame(self):
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE, _scroll_interval=0.05)
        last = text_width(light) - 20
        seen = offsets(light, last // 4 + 2)
        self.assertIn(last, seen)  # reached, not jumped over
        self.assertLessEqual(max(seen), last)

    def test_a_cube_matrix_keeps_one_column_a_frame(self):
        light, loop = scrolling_light(
            CONST.SCROLL_LOOP, profile=PROFILES.cube_matrix_profile(topology="2,2,2,2"), _scroll_interval=0.05,
        )
        self.assertEqual([1, 2], offsets(light, 2))
        self.assertAlmostEqual(0.05, loop.delays[-1])

    def test_no_step_while_the_lamp_cannot_take_frames(self):
        light, loop = scrolling_light(CONST.SCROLL_LOOP)
        drawn = []
        light._queue_scroll_frame = lambda: drawn.append(light._scroll_offset)
        for name, hold, release in (
            ("stuck, being brought back", lambda: setattr(light, "_link_recovery_running", True),
             lambda: setattr(light, "_link_recovery_running", False)),
            ("checks unanswered", lambda: setattr(light._lamp_client, "stream_silent", True),
             lambda: setattr(light._lamp_client, "stream_silent", False)),
            ("not reached", lambda: setattr(light._lamp_client, "is_connected", lambda: False),
             lambda: delattr(light._lamp_client, "is_connected")),
        ):
            with self.subTest(name):
                offset = light._scroll_offset
                hold()
                offsets(light, 3)
                self.assertEqual(offset, light._scroll_offset)
                self.assertEqual([], drawn)
                self.assertEqual(SCROLL_HOLD, loop.delays[-1])
                release()
                offsets(light, 1)
                self.assertEqual([offset + 1], drawn)
                drawn.clear()
        # Silent: direct mode again for the next frame.
        self.assertFalse(light._fx_mode_is_direct)


class StyleSettingTests(unittest.TestCase):
    def test_changing_the_style_starts_the_text_again(self):
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE)
        offsets(light, 5)
        light._scroll_direction = -1
        run(light.async_set_scroll_style(CONST.SCROLL_LOOP))
        self.assertEqual(CONST.SCROLL_LOOP, light._scroll_style)
        self.assertEqual((0, 1), (light._scroll_offset, light._scroll_direction))

    def test_set_scroll_turns_it_off_and_on_and_sets_its_interval(self):
        # set_scroll (the Text card's Off and speed): the switch's and the
        # interval number's own setting, their entities told.
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE)
        told = []
        light._notify = lambda *topics: told.extend(topics)
        restarted = []
        light.start_scroll_timer = lambda: restarted.append(light._scroll_interval)
        run(light.async_set_scroll(interval=0.1))
        self.assertEqual(0.1, light._scroll_interval)
        self.assertEqual([0.1], restarted)  # at once while it scrolls
        light.stop_scroll_timer = lambda: None
        run(light.async_set_scroll(enabled=False))
        self.assertFalse(light._scroll_enabled)
        self.assertFalse(light._is_scrolling)
        run(light.async_set_scroll(enabled=True))
        self.assertTrue(light._scroll_enabled)
        self.assertTrue(light._is_scrolling)
        self.assertEqual(["scroll_speed", "scroll_enabled", "scroll_enabled"], told)

    def test_an_unknown_style_is_refused(self):
        light = make_light()
        with self.assertRaises(ValueError):
            run(light.async_set_scroll_style("zigzag"))
        self.assertEqual(CONST.SCROLL_BOUNCE, light._scroll_style)

    def test_the_select_offers_both_styles(self):
        spec = next(spec for spec in SELECT.SETTING_SELECTS if spec.unique_suffix == "scroll_style")
        self.assertEqual(["Bounce", "Loop", "Re-enter"], list(spec.labels.values()))
        self.assertEqual("async_set_scroll_style", spec.setter)

    def test_the_style_comes_back_after_a_restart(self):
        saved = make_light(_scroll_style=CONST.SCROLL_LOOP).extra_state_attributes
        self.assertEqual(CONST.SCROLL_LOOP, saved["scroll_style"])
        fresh = make_light()
        fresh._restore_state(types.SimpleNamespace(state="on", attributes=saved))
        self.assertEqual(CONST.SCROLL_LOOP, fresh._scroll_style)
        # An unknown saved style keeps the default.
        fresh = make_light()
        fresh._restore_state(types.SimpleNamespace(state="on", attributes={"scroll_style": "zigzag"}))
        self.assertEqual(CONST.SCROLL_BOUNCE, fresh._scroll_style)
        # A state saved with the earlier name of Re-enter.
        fresh = make_light()
        fresh._restore_state(types.SimpleNamespace(state="on", attributes={"scroll_style": "loop_after_exit"}))
        self.assertEqual(CONST.SCROLL_REENTER, fresh._scroll_style)

    def test_the_earlier_name_of_re_enter_is_still_taken(self):
        # loop_after_exit (before Re-enter): an action, and the light's setter.
        self.assertEqual("reenter", CONST.SCROLL_REENTER)
        self.assertEqual(CONST.SCROLL_REENTER, CONST.scroll_style_name("loop_after_exit"))
        self.assertEqual(CONST.SCROLL_LOOP, CONST.scroll_style_name(CONST.SCROLL_LOOP))
        light = make_light()
        run(light.async_set_scroll_style("loop_after_exit"))
        self.assertEqual(CONST.SCROLL_REENTER, light._scroll_style)
        source = (Path(__file__).parents[1] / "custom_components" / "yeelight_cube" / "light_services_display.py").read_text(encoding="utf-8")
        self.assertIn("vol.All(vol.In([*SCROLL_STYLES, *LEGACY_SCROLL_STYLES]), scroll_style_name)", source)



class TextScrollsTests(unittest.TestCase):
    def test_the_lights_say_whether_the_text_is_wider_than_the_lamp(self):
        # text_scrolls: the cards' text settings read it (as the lamp draws).
        light = make_light()
        for text, wider in (("HI", False), ("", False), (LONG_TEXT, True)):
            light._custom_text = text
            self.assertEqual(wider, light.text_scrolls(), text)
            self.assertEqual(wider, light.extra_state_attributes["text_scrolls"])


class BackgroundColorTests(unittest.TestCase):
    def test_the_background_is_set_and_reported(self):
        # set_background_color: kept, redrawn, and reported to the cards.
        light = make_light()
        drawn = []

        async def redraw(**kwargs):
            drawn.append(kwargs.get("update_type"))

        light.async_apply_display_mode = redraw
        run(light.async_set_background_color((0, 0, 40)))
        self.assertEqual((0, 0, 40), light._background_color)
        self.assertEqual(["color_change"], drawn)
        self.assertEqual([0, 0, 40], list(light.extra_state_attributes["background_color"]))


if __name__ == "__main__":
    unittest.main()
