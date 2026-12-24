"""The built-in modes' controls (light_actions_native: the clock style,
native effect and direction selects, the speed and intensity numbers, the
clock option switches, set_clock_style): each setting is recorded at once,
and sent to the lamp only while what it shows reads it. set_native_effect's
rollback: test_native_effect_card."""

import unittest
from unittest.mock import AsyncMock, Mock

import fakes
from fakes import make_light, module, run

fakes.install_stubs()
CONST = module("const")
CATALOG = module("effect_catalog")

# An effect with directions, one without.
WITH_DIRECTIONS = next(name for name, spec in CATALOG.NATIVE_EFFECTS.items() if spec.get("directions"))
WITHOUT_DIRECTIONS = next(name for name, spec in CATALOG.NATIVE_EFFECTS.items() if not spec.get("directions"))
CLOCK_STYLES = list(CATALOG.NATIVE_CLOCK_STYLES)


def light(mode=CONST.MODE_NATIVE_EFFECT, on=True, **overrides):
    """A real light whose redraw is recorded, showing ``mode``."""
    light = make_light(async_apply_display_mode=AsyncMock(return_value=True), **overrides)
    light._enter_mode(mode)
    light._is_on = on
    return light


def redraws(light):
    return [call.kwargs for call in light.async_apply_display_mode.await_args_list]


SENT = [{"update_type": "color_change"}]


class NativeEffectSelectTests(unittest.TestCase):
    def test_an_effect_chosen_while_effects_show_is_sent(self):
        lamp = light()
        run(lamp.async_select_native_effect(WITH_DIRECTIONS))
        self.assertEqual(WITH_DIRECTIONS, lamp._native_effect)
        self.assertEqual(SENT, redraws(lamp))

    def test_off_or_in_another_mode_it_is_only_recorded(self):
        for mode, on in ((CONST.MODE_NATIVE_EFFECT, False), (CONST.MODE_CLOCK, True)):
            with self.subTest(mode=mode, on=on):
                lamp = light(mode, on)
                run(lamp.async_select_native_effect(WITH_DIRECTIONS))
                self.assertEqual(WITH_DIRECTIONS, lamp._native_effect)  # shown when it runs
                self.assertEqual([], redraws(lamp))

    def test_a_direction_is_sent_only_to_an_effect_that_has_directions(self):
        lamp = light(_native_effect=WITH_DIRECTIONS)
        run(lamp.async_select_native_effect_direction("Left"))
        self.assertEqual("Left", lamp._native_effect_direction)
        self.assertEqual(SENT, redraws(lamp))
        # An effect without directions: recorded for the next one that has.
        lamp = light(_native_effect=WITHOUT_DIRECTIONS)
        run(lamp.async_select_native_effect_direction("Up"))
        self.assertEqual("Up", lamp._native_effect_direction)
        self.assertEqual([], redraws(lamp))
        # Off: nothing sent either.
        lamp = light(on=False, _native_effect=WITH_DIRECTIONS)
        run(lamp.async_select_native_effect_direction("Up"))
        self.assertEqual([], redraws(lamp))


class ClockControlTests(unittest.TestCase):
    def test_a_clock_style_is_sent_while_the_clock_shows(self):
        lamp = light(CONST.MODE_CLOCK)
        run(lamp.async_select_clock_style(CLOCK_STYLES[1]))
        self.assertEqual(CLOCK_STYLES[1], lamp._native_clock_style)
        self.assertEqual(SENT, redraws(lamp))
        lamp = light(CONST.MODE_NATIVE_EFFECT)
        run(lamp.async_select_clock_style(CLOCK_STYLES[2]))
        self.assertEqual(CLOCK_STYLES[2], lamp._native_clock_style)
        self.assertEqual([], redraws(lamp))

    def test_a_clock_option_is_sent_while_the_clock_shows_and_the_lamp_is_on(self):
        for mode, on, sent in (
            (CONST.MODE_CLOCK, True, SENT),
            (CONST.MODE_CLOCK, False, []),
            (CONST.MODE_NATIVE_EFFECT, True, []),
        ):
            with self.subTest(mode=mode, on=on):
                lamp = light(mode, on)
                run(lamp.async_set_clock_option("_native_clock_12_hour", True))
                self.assertTrue(lamp._native_clock_12_hour)
                self.assertEqual(sent, redraws(lamp))

    def test_set_clock_style_records_every_setting_and_shows_the_clock(self):
        lamp = light(CONST.MODE_NATIVE_EFFECT, check_clock_allowed=Mock())
        run(lamp.async_set_clock_settings(
            style_id=CLOCK_STYLES[3], has_color=True, clock_color=0xFF0000, content="time_date",
            twelve_hour=1, colon_blink=0, color_mode="normal", speed=999, intensity=40,
        ))
        lamp.check_clock_allowed.assert_called_once_with()
        self.assertEqual(CONST.MODE_CLOCK, lamp._mode)
        self.assertEqual(
            (CLOCK_STYLES[3], 0xFF0000, "time_date", True, True, False, "normal", 40),
            (lamp._native_clock_style, lamp._native_clock_color, lamp._native_clock_content,
             lamp._native_clock_show_date, lamp._native_clock_12_hour, lamp._native_clock_colon_blink,
             lamp._native_clock_color_mode, lamp._native_effect_intensity),
        )
        self.assertEqual(255, lamp._native_effect_speed)  # within the lamp's range
        self.assertEqual(SENT, redraws(lamp))
        # The style's own color again, and the slowest speed at the least.
        run(lamp.async_set_clock_settings(has_color=True, clock_color=None, speed=-5, content="time"))
        self.assertIsNone(lamp._native_clock_color)
        self.assertEqual(1, lamp._native_effect_speed)
        self.assertFalse(lamp._native_clock_show_date)

    def test_without_activate_another_mode_keeps_showing(self):
        lamp = light(CONST.MODE_NATIVE_EFFECT, check_clock_allowed=Mock())
        run(lamp.async_set_clock_settings(style_id=CLOCK_STYLES[0], activate=False))
        lamp.check_clock_allowed.assert_not_called()
        self.assertEqual(CONST.MODE_NATIVE_EFFECT, lamp._mode)
        self.assertEqual(CLOCK_STYLES[0], lamp._native_clock_style)  # for when the clock shows
        self.assertEqual([], redraws(lamp))

    def test_a_clock_the_lamp_cannot_show_changes_nothing(self):
        refused = type("Refused", (Exception,), {})
        lamp = light(CONST.MODE_NATIVE_EFFECT, check_clock_allowed=Mock(side_effect=refused))
        style = lamp._native_clock_style
        with self.assertRaises(refused):
            run(lamp.async_set_clock_settings(style_id=CLOCK_STYLES[-1]))
        self.assertEqual((CONST.MODE_NATIVE_EFFECT, style), (lamp._mode, lamp._native_clock_style))
        self.assertEqual([], redraws(lamp))


class EffectSettingTests(unittest.TestCase):
    def test_a_speed_or_intensity_is_sent_only_where_it_is_read(self):
        for mode, on, reads, sent in (
            (CONST.MODE_NATIVE_EFFECT, True, True, SENT),
            (CONST.MODE_CLOCK, True, True, SENT),       # the clock's background
            (CONST.MODE_NATIVE_EFFECT, True, False, []),  # the effect ignores it
            (CONST.MODE_NATIVE_EFFECT, False, True, []),
            (CONST.MODE_RANDOM_COLORS, True, True, []),  # no effect shows
        ):
            with self.subTest(mode=mode, on=on, reads=reads):
                lamp = light(mode, on, effect_setting_applies=Mock(return_value=reads))
                run(lamp.async_set_effect_setting("_native_effect_speed", 77, "speed"))
                self.assertEqual(77, lamp._native_effect_speed)  # recorded in every case
                self.assertEqual(sent, redraws(lamp))
                if sent:
                    lamp.effect_setting_applies.assert_called_with("speed")


if __name__ == "__main__":
    unittest.main()
