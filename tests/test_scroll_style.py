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


class _Timer:
    def cancel(self):
        pass


class _Loop:
    def __init__(self):
        self.delays = []

    def call_later(self, delay, callback, *args):
        self.delays.append(delay)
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
    for _ in range(steps):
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
        self.assertEqual(light._scroll_speed * 2, loop.delays[last])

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
        self.assertEqual({light._scroll_speed}, set(loop.delays[1:]))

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
        light, loop = scrolling_light(CONST.SCROLL_LOOP_AFTER_EXIT)
        width = text_width(light)
        self.assertEqual((-19, width), (light._min_scroll_offset, light._max_scroll_offset))
        seen = offsets(light, width + 3)
        # From its beginning, until its last column has left the panel...
        self.assertEqual(list(range(1, width + 1)), seen[:width])
        # ...then its first column on the right edge, and on to the left.
        self.assertEqual([-19, -18, -17], seen[width:])
        # Every step at the same pace.
        self.assertEqual({light._scroll_speed}, set(loop.delays[1:]))

    def test_one_empty_frame_then_the_text_enters_alone(self):
        light, _ = scrolling_light(CONST.SCROLL_LOOP_AFTER_EXIT)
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
        light, _ = scrolling_light(CONST.SCROLL_LOOP_AFTER_EXIT)
        light._scroll_offset = -15
        run(light._apply_display_mode_internal())
        width = light._panel_width()
        lit_columns = {index % width for index, module in enumerate(light._layout.device_layout)
                       if module.data[0] != "#000000"}
        self.assertTrue(lit_columns)
        self.assertTrue(all(column >= 15 for column in lit_columns))
        self.assertEqual(-15, light._scroll_offset)


class StyleSettingTests(unittest.TestCase):
    def test_changing_the_style_starts_the_text_again(self):
        light, _ = scrolling_light(CONST.SCROLL_BOUNCE)
        offsets(light, 5)
        light._scroll_direction = -1
        run(light.async_set_scroll_style(CONST.SCROLL_LOOP))
        self.assertEqual(CONST.SCROLL_LOOP, light._scroll_style)
        self.assertEqual((0, 1), (light._scroll_offset, light._scroll_direction))

    def test_an_unknown_style_is_refused(self):
        light = make_light()
        with self.assertRaises(ValueError):
            run(light.async_set_scroll_style("zigzag"))
        self.assertEqual(CONST.SCROLL_BOUNCE, light._scroll_style)

    def test_the_select_offers_both_styles(self):
        spec = next(spec for spec in SELECT.SETTING_SELECTS if spec.unique_suffix == "scroll_style")
        self.assertEqual(["Bounce", "Loop", "Loop after exit"], list(spec.labels.values()))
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


if __name__ == "__main__":
    unittest.main()
