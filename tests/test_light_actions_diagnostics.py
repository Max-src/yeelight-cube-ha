"""What the diagnostics actions (light_services_diagnostics) change on the
light around a raw lamp command (light_actions_diagnostics): the state a
clock or effect command leaves, set as choosing the same from the device
page would (reflect_lamp_command, its clock data), and what a built-in mode
command makes the light forget. The actions themselves: test_fx_guard,
test_native_features."""

import base64
import unittest

import fakes
from fakes import make_light, module

fakes.install_stubs()
CONST = module("const")
CATALOG = module("effect_catalog")
NATIVE = module("light_native")

CLOCK_STYLES = list(CATALOG.NATIVE_CLOCK_STYLES)
WITH_DIRECTIONS = next(name for name, spec in CATALOG.NATIVE_EFFECTS.items() if spec.get("directions"))


def clock_data(*values):
    return base64.b64encode(bytes(values)).decode("ascii")


class ClockCommandTests(unittest.TestCase):
    def setUp(self):
        self.light = make_light()
        self.light._native_clock_content = "time"

    def reflect(self, style=None, config=None):
        self.light.reflect_lamp_command(True, CLOCK_STYLES[2] if style is None else style, config, None)

    def test_a_clock_command_is_the_clock_with_its_style_color_and_options(self):
        # [content, UTC offset, 12-hour, colon]: the colon byte is inverted
        # (0 blinks, 1 is steady).
        self.reflect(config={"color": [0xFF00FF], "data": clock_data(2, 3, 1, 0)})
        light = self.light
        self.assertEqual((CONST.MODE_CLOCK, CLOCK_STYLES[2]), (light._mode, light._native_clock_style))
        self.assertEqual(0xFF00FF, light._native_clock_color)
        self.assertEqual(("time_date", True), (light._native_clock_content, light._native_clock_show_date))
        self.assertTrue(light._native_clock_12_hour)
        self.assertTrue(light._native_clock_colon_blink)
        self.reflect(config={"color": 0x00FF00, "data": clock_data(3, 0, 0, 1)})
        self.assertEqual(0x00FF00, light._native_clock_color)  # a number as well as a list
        self.assertEqual(("date", False), (light._native_clock_content, light._native_clock_show_date))
        self.assertFalse(light._native_clock_12_hour)
        self.assertFalse(light._native_clock_colon_blink)

    def test_no_color_is_the_style_s_own(self):
        self.light._native_clock_color = 0x123456
        self.reflect(config={"data": clock_data(1)})
        self.assertIsNone(self.light._native_clock_color)
        self.assertEqual("time", self.light._native_clock_content)

    def test_an_unknown_style_or_no_config_changes_only_what_is_known(self):
        light = self.light
        light._native_clock_style, light._native_clock_color = CLOCK_STYLES[0], 0x123456
        self.reflect(style=-1)  # not a style: the style kept; no config: the rest too
        self.assertEqual(CONST.MODE_CLOCK, light._mode)
        self.assertEqual((CLOCK_STYLES[0], 0x123456), (light._native_clock_style, light._native_clock_color))
        self.reflect(config="not a dict")
        self.assertEqual(0x123456, light._native_clock_color)

    def test_clock_data_the_lamp_cannot_have_sent_changes_nothing(self):
        light = self.light
        light._native_clock_12_hour, light._native_clock_colon_blink = True, True
        self.reflect(config={"color": 1, "data": "%%% not base64"})
        self.assertEqual(("time", True, True), (
            light._native_clock_content, light._native_clock_12_hour, light._native_clock_colon_blink))
        # An unknown content byte keeps the content; a short payload only
        # changes what it holds.
        self.reflect(config={"color": 1, "data": clock_data(9)})
        self.assertEqual("time", light._native_clock_content)
        self.assertEqual((True, True), (light._native_clock_12_hour, light._native_clock_colon_blink))


class EffectCommandTests(unittest.TestCase):
    def setUp(self):
        self.light = make_light()
        self.spec = CATALOG.NATIVE_EFFECTS[WITH_DIRECTIONS]

    def reflect(self, config):
        self.light.reflect_lamp_command(False, None, config, WITH_DIRECTIONS)

    def test_an_effect_command_is_that_effect_with_its_settings(self):
        light = self.light
        light._native_effect_direction = self.spec["directions"][0]
        wanted = self.spec["directions"][-1]
        self.reflect({"rate": 90, "intensity": 30, "direction": NATIVE.label_direction(light, self.spec, wanted)})
        self.assertEqual((CONST.MODE_NATIVE_EFFECT, WITH_DIRECTIONS), (light._mode, light._native_effect))
        self.assertEqual((90, 30, wanted), (
            light._native_effect_speed, light._native_effect_intensity, light._native_effect_direction))

    def test_settings_are_kept_within_the_lamp_s_range_and_bad_ones_ignored(self):
        light = self.light
        self.reflect({"rate": 999, "intensity": 0})
        self.assertEqual((255, 1), (light._native_effect_speed, light._native_effect_intensity))
        direction = light._native_effect_direction
        self.reflect({"rate": "fast", "intensity": None, "direction": 99})
        self.assertEqual((255, 1, direction), (
            light._native_effect_speed, light._native_effect_intensity, light._native_effect_direction))

    def test_no_config_sets_only_the_effect(self):
        light = self.light
        speed = light._native_effect_speed
        self.reflect(None)
        self.assertEqual((CONST.MODE_NATIVE_EFFECT, WITH_DIRECTIONS, speed), (
            light._mode, light._native_effect, light._native_effect_speed))

    def test_neither_a_clock_nor_a_known_effect_changes_nothing(self):
        light = self.light
        mode, effect = light._mode, light._native_effect
        light.reflect_lamp_command(False, None, {"rate": 10}, None)
        self.assertEqual((mode, effect), (light._mode, light._native_effect))


class BuiltinModeTests(unittest.TestCase):
    def test_a_built_in_mode_command_leaves_the_lamp_on_and_its_brightness_unknown(self):
        light = make_light()
        light._is_on, light._fx_mode_is_direct, light._in_native_fw_mode = False, True, False
        light._last_hardware_brightness, light._last_fx_mode_time = 80, 123.0
        light.note_raw_builtin_command()
        self.assertTrue(light._is_on)
        self.assertEqual((False, True), (light._fx_mode_is_direct, light._in_native_fw_mode))
        self.assertIsNone(light._last_hardware_brightness)  # sent again with direct mode
        self.assertEqual(0.0, light._last_fx_mode_time)

    def test_the_record_of_a_raw_effect_and_direct_mode(self):
        light = make_light()
        self.assertIsNone(light.raw_fx_effect)
        light.raw_fx_effect = ("set_fx_effect", 5)
        self.assertEqual(("set_fx_effect", 5), light.raw_fx_effect)
        light._fx_mode_is_direct = True
        light.forget_direct_mode()
        self.assertFalse(light._fx_mode_is_direct)
        light._is_on = False
        light.note_lamp_on()
        self.assertTrue(light._is_on)

    def test_the_clock_s_utc_offset_is_noted(self):
        light = make_light(_native_clock_timezone_hours=lambda: 5)
        light.note_clock_timezone()
        self.assertEqual(5, light._native_clock_timezone_offset)


if __name__ == "__main__":
    unittest.main()
