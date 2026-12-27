"""The text modes: the gallery previews (preview_gradient_modes) draw every
mode exactly as the lamp shows it (_apply_display_mode_internal)."""

import sys as _sys

# Other test files import this one as tests.test_text_modes, test discovery as
# test_text_modes: one module under both names, so its setup runs once and a patch
# of it is seen by all.
for _name in ("test_text_modes", "tests.test_text_modes"):
    _sys.modules.setdefault(_name, _sys.modules[__name__])

import itertools
import json
import shutil
import subprocess
from pathlib import Path
import ast
import math
import random
import zlib
import re
import traceback
import types
import unittest
from unittest.mock import Mock

from tests.test_native_features import (
    COLOR_UTILS,
    CONSTANTS,
    LIGHT_SOURCE,
    ROOT,
    _load_standalone_functions,
)
from fakes import QuietLogger, run

# layout.py without its one relative import (only the encoder uses it).
LAYOUT = {}
exec(
    compile(
        (ROOT / "layout.py").read_text(encoding="utf-8").replace(
            "from .lamp_client import LampClient\n", ""
        ),
        "layout.py",
        "exec",
    ),
    LAYOUT,
)

MODES = [
    "Solid Color",
    "Letter Gradient",
    "Column Gradient",
    "Row Gradient",
    "Angle Gradient",
    "Radial Gradient",
    "Letter Angle Gradient",
    "Letter Vertical Gradient",
    "Random Colors",
    "Repeating Colors",
]

NAMESPACE = {
    **{
        name: CONSTANTS[name]
        for name in (
            "MODE_CLOCK", "MODE_NATIVE_EFFECT", "MODE_RANDOM_COLORS", "MODE_REPEATING_COLORS", "ORIENTATION_NORMAL",
            "PANEL_FULL_CHAR", "SCROLL_BOUNCE", "SCROLL_LOOP", "SCROLL_REENTER", "SCROLL_LOOP_GAP", "TEXT_RENDER_MODES",
        )
    },
    **{name: LAYOUT[name] for name in ("FONT_MAPS", "Module", "TOTAL_COLUMNS", "TOTAL_ROWS", "char_advance", "glyph_cells", "glyph_for")},
    "rgb_to_hex": COLOR_UTILS["rgb_to_hex"],
    "math": math,
    "random": random,
    "zlib": zlib,
    "traceback": traceback,
    "_LOGGER": QuietLogger(),
    "is_connection_error": lambda error: False,
    "is_quota_error": lambda error: False,
    "_MISSING_GLYPHS": set(),
    "MODULE_SIZE": 5,
    "KEEP": object(),
    "GRADIENT_PREVIEW_MODES": tuple(MODES),
}
METHODS = {
    "_apply_display_mode_internal", "_text_mode_frame", "_looped_text_frame", "_text_mode_frame_on", "_text_lanes", "_place_frame",
    "_panel_gradient_place", "_letter_angle_place",
    # _apply_display_mode_internal's steps, one per kind of content.
    "_show_custom_drawing", "_show_text", "_show_background",
    "_repeating_colors", "_random_colors_rng", "place_pixels", "_char_advance", "get_positions_for_letter",
    "calculate_multi_gradient_color", "calculate_text_offset", "text_offset", "_loops", "_scrolls_one_way", "_scroll_range", "_end_scroll",
    "_flip_position", "_flip_positions", "_shown_columns", "text_columns", "_panel_width", "_glyph_cells", "gradient_preview", "font_previews",
    # light_state's transitions, which the renderer goes through.
    "_enter_mode", "_set_scrolling", "_set_display_frozen", "_reset_scroll", "_clear_scroll_range",
}
FUNCTIONS = _load_standalone_functions(
    LIGHT_SOURCE, METHODS, dict(NAMESPACE)
)
def PREVIEW(lamp, mode):
    """preview_gradient_modes's frame (light_actions_display.gradient_preview)."""
    return lamp.gradient_preview(mode)


class Lamp:
    """The renderer's state and methods, without Home Assistant."""

    # The renderer's own (light_render): the modes that default to two colors.
    _GRADIENT_TEXT_MODES = ast.literal_eval(
        re.search(r"_GRADIENT_TEXT_MODES = (\([^)]*\))", LIGHT_SOURCE).group(1)
    )

    def __init__(self, **state):
        self._mode = "Solid Color"
        self._matrix_mode = "Solid Color"
        self._custom_text = "HI"
        self._text_colors = [(255, 0, 0)]
        self._angle = 0
        self._font = "basic"
        self._alignment = "center"
        self._scroll_offset = 0
        self._max_scroll_offset = 0
        self._scroll_enabled = False
        self._is_scrolling = False
        self._full_panel = False
        self._background_color = (0, 0, 0)
        self._custom_draw_active = False
        self._custom_pixels = None
        self._orientation = CONSTANTS["ORIENTATION_NORMAL"]
        self._ip = "test"
        self._layout = types.SimpleNamespace(
            device_layout=[LAYOUT["Module"]("1x1", ["#000000"]) for _ in range(100)]
        )
        self.__dict__.update(state)

    async def apply(self):
        pass

    def stop_scroll_timer(self):
        pass

    def start_scroll_timer(self):
        pass


STATIC = {"_repeating_colors", "_random_colors_rng"}
for _name in METHODS & FUNCTIONS.keys():
    setattr(Lamp, _name, staticmethod(FUNCTIONS[_name]) if _name in STATIC else FUNCTIONS[_name])


def lamp_frame(**state):
    """What the lamp shows: the hex color of each of its 100 pixels."""
    lamp = Lamp(**state)
    random.seed(7)
    run(lamp._apply_display_mode_internal())
    return [module.data[0] for module in lamp._layout.device_layout]


def preview_frame(**state):
    """The gallery preview of the lamp's mode, as hex colors."""
    lamp = Lamp(**state)
    random.seed(7)
    colors = PREVIEW(lamp, lamp._mode)
    return [COLOR_UTILS["rgb_to_hex"](tuple(color)) for color in colors]


CASES = [
    {"_custom_text": text, "_font": font, "_alignment": alignment, "_text_colors": colors, "_angle": angle}
    for text, font, alignment, colors, angle in itertools.product(
        ["HI", "A B", "1:2", "W"],
        ["basic", "fat", "comic", "native"],
        ["left", "center", "right"],
        [[(255, 0, 0)], [(255, 0, 0), (0, 128, 255), (250, 220, 10)]],
        [0, 37, 200],
    )
] + [
    # Scrolling text (wider than the panel), at its start and further on.
    {"_custom_text": "HELLO WORLD", "_text_colors": [(10, 200, 30), (200, 10, 90)], "_angle": 120, "_scroll_offset": offset}
    for offset in (0, 7)
] + [
    {"_full_panel": True, "_custom_text": "", "_text_colors": [(255, 0, 0), (0, 0, 255)], "_angle": 45},
    {"_custom_text": "", "_text_colors": [(255, 0, 0)]},
]


class TextModeTests(unittest.TestCase):
    def test_previews_draw_each_mode_as_the_lamp(self):
        for mode, case in itertools.product(MODES, CASES):
            state = {**case, "_mode": mode}
            with self.subTest(mode=mode, **{k.lstrip("_"): v for k, v in case.items()}):
                self.assertEqual(lamp_frame(**state), preview_frame(**state))

    def test_a_flipped_lamp_shows_the_preview_turned_round(self):
        for mode in MODES:
            state = {"_mode": mode, "_custom_text": "AB", "_text_colors": [(255, 0, 0), (0, 0, 255)], "_angle": 30}
            flipped = lamp_frame(**state, _orientation=CONSTANTS["ORIENTATION_FLIPPED"])
            with self.subTest(mode=mode):
                self.assertEqual(flipped, preview_frame(**state)[::-1])

    def test_every_mode_lights_the_pixels_of_solid_color(self):
        # Only the colors differ between the modes: a space keeps its width
        # (Letter Vertical once ran the words together) and glyphs drawn off
        # their cell's first column (the native "1", '"') keep every pixel
        # (Column Gradient once dropped them).
        for text, font in itertools.product(["A B", '1"1', "HI 7"], ["basic", "native"]):
            lit = {
                mode: [color != "#000000" for color in lamp_frame(
                    _mode=mode, _custom_text=text, _font=font, _alignment="left",
                    _text_colors=[(255, 0, 0), (0, 0, 255)],
                )]
                for mode in MODES
            }
            for mode in MODES:
                with self.subTest(mode=mode, text=text, font=font):
                    self.assertEqual(lit[mode], lit["Solid Color"])


class ShownColumnsTests(unittest.TestCase):
    """A Cube Matrix with 3 blocks shows 15 columns (device_profile.columns):
    the gradients span those, not 20, so their last colour shows, and their
    gallery previews draw the same (2026-11-15: an angle gradient ended in
    the hidden columns)."""

    MATRIX = {"device_profile": types.SimpleNamespace(columns=15)}

    def test_the_gradients_span_the_columns_shown(self):
        state = {
            **self.MATRIX, "_mode": "Angle Gradient", "_full_panel": True, "_custom_text": "",
            "_text_colors": [(255, 0, 0), (0, 0, 255)], "_angle": 0,
        }
        frame = lamp_frame(**state)
        self.assertEqual(frame[0], "#FF0000")
        self.assertEqual(frame[14], "#0000FF")  # the last column shown ends it
        self.assertEqual(set(frame[15:20]), {"#000000"})  # nothing past it
        self.assertEqual(frame, preview_frame(**state))

    def test_previews_draw_each_mode_as_the_lamp(self):
        for mode, case in itertools.product(MODES, CASES[::7]):
            state = {**case, **self.MATRIX, "_mode": mode}
            with self.subTest(mode=mode, **{k.lstrip("_"): v for k, v in case.items()}):
                frame = lamp_frame(**state)
                self.assertEqual(frame, preview_frame(**state))
                self.assertEqual({frame[row * 20 + col] for row in range(5) for col in range(15, 20)}, {"#000000"})


class TurnedPictureTests(unittest.TestCase):
    """A new mount publishes the picture as the redraw for it draws it
    (light._turn_published_picture), not the old one a moment in the wrong
    place: the state is written before that redraw."""

    turn = staticmethod(_load_standalone_functions(
        LIGHT_SOURCE, {"_turn_published_picture"}, {}
    )["_turn_published_picture"])

    def test_the_published_picture_is_the_redraw_s(self):
        pixels = [
            {"position": position, "color": [position * 2, 255 - position, 40]}
            for position in (0, 3, 21, 47, 99)
        ]
        cases = {
            "pixel art": {
                "_custom_draw_active": True, "_custom_pixels": pixels,
                "_remember_drawing": lambda *args, **kwargs: None,
            },
            "text": {"_mode": "Letter Gradient", "_custom_text": "AB", "_text_colors": [(255, 0, 0), (0, 0, 255)]},
        }
        normal, flipped = CONSTANTS["ORIENTATION_NORMAL"], CONSTANTS["ORIENTATION_FLIPPED"]
        for name, state in cases.items():
            with self.subTest(name):
                drawn = lamp_frame(**state)
                light = types.SimpleNamespace(
                    _orientation=normal, lamp_draws_matrix=False, _base_matrix_colors=list(drawn),
                )
                self.turn(light, flipped)
                self.assertEqual(light._base_matrix_colors, lamp_frame(**state, _orientation=flipped))
                # The same flip (right to down): nothing to turn.
                light._orientation = flipped
                self.turn(light, flipped)
                self.assertEqual(light._base_matrix_colors, lamp_frame(**state, _orientation=flipped))

    def test_what_the_lamp_draws_itself_is_not_turned(self):
        light = types.SimpleNamespace(
            _orientation=CONSTANTS["ORIENTATION_NORMAL"], lamp_draws_matrix=True,
            _base_matrix_colors=[(1, 2, 3), (4, 5, 6)],
        )
        self.turn(light, CONSTANTS["ORIENTATION_FLIPPED"])
        self.assertEqual(light._base_matrix_colors, [(1, 2, 3), (4, 5, 6)])


class RepeatingColorsTests(unittest.TestCase):
    """Repeating Colors (formerly Panel Color Sequence): the colors one pixel
    after another over the panel, repeated. The text shows that pattern where
    it lights, from its first column (it was always the whole panel); the
    whole panel shows all of it, as before. Its gallery preview the same."""

    COLORS = [(255, 0, 0), (0, 0, 255), (0, 255, 0)]
    SEQUENCE = ["#FF0000", "#0000FF", "#00FF00"]
    PATTERN = [("#FF0000", "#0000FF", "#00FF00")[pos % 3] for pos in range(100)]

    def test_the_whole_panel_shows_the_whole_pattern(self):
        for text in ["", "HI", "HELLO WORLD"]:
            state = {
                "_mode": "Repeating Colors",
                "_custom_text": text,
                "_full_panel": True,
                "_text_colors": self.COLORS,
            }
            with self.subTest(text=text):
                self.assertEqual(lamp_frame(**state), self.PATTERN)
                self.assertEqual(preview_frame(**state), self.PATTERN)
        # Turned round on a flipped lamp, like every other mode.
        flipped = lamp_frame(
            _mode="Repeating Colors", _text_colors=self.COLORS, _full_panel=True,
            _orientation=CONSTANTS["ORIENTATION_FLIPPED"],
        )
        self.assertEqual(flipped, self.PATTERN[::-1])

    def test_the_text_shows_the_pattern_where_it_lights(self):
        # Left-aligned, the text starts on the first column: the pattern as
        # on the whole panel.
        for text in ["HI", "A B", "HELLO WORLD"]:
            shape = lamp_frame(_mode="Solid Color", _custom_text=text, _alignment="left", _text_colors=[(255, 255, 255)])
            state = {"_mode": "Repeating Colors", "_custom_text": text, "_alignment": "left", "_text_colors": self.COLORS}
            expected = [
                "#000000" if lit == "#000000" else color
                for lit, color in zip(shape, self.PATTERN)
            ]
            with self.subTest(text=text):
                self.assertIn("#FFFFFF", shape)
                self.assertEqual(lamp_frame(**state), expected)
                self.assertEqual(preview_frame(**state), expected)

    def test_red_without_colors_or_for_an_invalid_one(self):
        self.assertEqual(
            set(lamp_frame(_mode="Repeating Colors", _text_colors=[], _full_panel=True)), {"#FF0000"}
        )
        self.assertEqual(
            lamp_frame(_mode="Repeating Colors", _text_colors=[(0, 0, 255), "bad"], _full_panel=True)[:2],
            ["#0000FF", "#FF0000"],
        )


class ColorsFollowTheLettersTests(unittest.TestCase):
    """A scrolling text's colors move with its letters in Random Colors,
    Repeating Colors, Column Gradient and Letter Angle Gradient: one scroll
    step later each pixel has the color it had, one column to the left
    (Random Colors drew again at each step, the letters of Repeating Colors
    moved over a fixed pattern, Column Gradient counted from the panel's
    edge, and a Letter Angle letter half past an edge took its colors from
    the next row). Random Colors draws again for another text only."""

    COLORS = [(255, 0, 0), (0, 0, 255), (0, 255, 0), (250, 220, 10)]

    def test_each_pixel_keeps_its_color_one_step_later(self):
        for mode in ("Random Colors", "Repeating Colors", "Column Gradient", "Letter Angle Gradient"):
            for step in (3, 8):
                state = {"_mode": mode, "_custom_text": "HELLO WORLD", "_text_colors": self.COLORS}
                before = lamp_frame(**state, _scroll_offset=step)
                after = lamp_frame(**state, _scroll_offset=step + 1)
                moved = [
                    after[row * 20 + col] == before[row * 20 + col + 1]
                    for row in range(5) for col in range(19)
                ]
                with self.subTest(mode=mode, step=step):
                    self.assertTrue(all(moved))
                    self.assertGreater(len(set(after)), 2)

    def test_column_gradient_spans_the_text_wherever_it_is_aligned(self):
        # Centred or right-aligned, the text shows the same colors as on the
        # left, moved: the whole gradient, not mostly its last color.
        colors = [(255, 0, 0), (0, 0, 255)]
        left = lamp_frame(_mode="Column Gradient", _custom_text="HI", _alignment="left", _text_colors=colors)
        lit = [col for col in range(20) if left[col] != "#000000" or left[40 + col] != "#000000"]
        for alignment in ("center", "right"):
            frame = lamp_frame(_mode="Column Gradient", _custom_text="HI", _alignment=alignment, _text_colors=colors)
            shift = next(col for col in range(20) if any(frame[row * 20 + col] != "#000000" for row in range(5)))
            with self.subTest(alignment=alignment):
                self.assertGreater(shift, 0)
                for row in range(5):
                    for col in range(lit[0], lit[-1] + 1):
                        self.assertEqual(frame[row * 20 + col + shift], left[row * 20 + col])
        self.assertEqual(left[0], "#FF0000")
        self.assertIn("#0000FF", left)

    def test_random_colors_stay_for_the_text_and_change_for_another(self):
        state = {"_mode": "Random Colors", "_text_colors": self.COLORS, "_alignment": "left"}
        first = lamp_frame(**state, _custom_text="ABCD")
        random.seed(99)  # the global draw plays no part
        self.assertEqual(first, lamp_frame(**state, _custom_text="ABCD"))
        other = lamp_frame(**state, _custom_text="ABCE")
        self.assertNotEqual(first[:15], other[:15])


class RenamedModeTests(unittest.TestCase):
    """The color sequence modes' former names still lead to them."""

    def test_former_names(self):
        name = CONSTANTS["display_mode_name"]
        self.assertEqual(name("Text Color Sequence"), "Random Colors")
        self.assertEqual(name("Panel Color Sequence"), "Repeating Colors")
        self.assertEqual(name("Solid Color"), "Solid Color")
        self.assertIn("Random Colors", CONSTANTS["MATRIX_DISPLAY_MODES"])
        self.assertNotIn("Text Color Sequence", CONSTANTS["MATRIX_DISPLAY_MODES"])



class GlyphTests(unittest.TestCase):
    def test_a_space_is_drawn_as_nothing_without_a_warning(self):
        # A space is an empty glyph in every font: it used to log a warning
        # at every redraw (about 400 a minute for a scrolling text).
        logger = Mock()
        functions = _load_standalone_functions(
            LIGHT_SOURCE, {"get_positions_for_letter"},
            {**NAMESPACE, "_LOGGER": logger, "_MISSING_GLYPHS": set()},
        )
        lamp = types.SimpleNamespace(_font="basic")
        positions = functions["get_positions_for_letter"]
        self.assertEqual([], positions(lamp, " "))
        logger.warning.assert_not_called()
        self.assertTrue(positions(lamp, "A"))
        # An accented letter the font has no glyph for: without its accent.
        self.assertEqual(positions(lamp, "E"), positions(lamp, "É"))
        self.assertEqual(positions(lamp, "r"), positions(lamp, "ř"))
        logger.warning.assert_not_called()
        # A character the font lacks: reported once, not at every redraw.
        for _ in range(3):
            self.assertEqual([], positions(lamp, "☃"))
        self.assertEqual(1, logger.warning.call_count)


class FontSelectorTests(unittest.TestCase):
    """The Gradient card's font tiles (www/font-frame.js) draw a text as the
    lamp does: the same fonts, spacing and alignment."""

    WWW = Path(__file__).parents[1] / "custom_components" / "yeelight_cube" / "www"

    def test_the_card_lists_every_text_mode(self):
        # text-modes.js: the modes the backend draws previews of.
        source = (self.WWW / "text-modes.js").read_text(encoding="utf-8")
        names = re.findall(r'^  "([A-Za-z ]+)",', source, re.M)
        self.assertEqual(MODES, names)
        actions = (ROOT / "light_actions_display.py").read_text(encoding="utf-8")
        block = actions[actions.index("GRADIENT_PREVIEW_MODES = ("):]
        block = block[:block.index(")")]
        listed = re.findall(r'"([A-Za-z ]+)"', block) + re.findall(r"MODE_(RANDOM|REPEATING)_COLORS", block)
        self.assertEqual(len(MODES), len(listed))

    def test_the_card_lists_every_font_in_order(self):
        source = (self.WWW / "font-frame.js").read_text(encoding="utf-8")
        start = source.index("FONT_NAMES = [")
        names = re.findall(r'"([a-z]+)"', source[start:source.index("];", start)])
        self.assertEqual(names, list(LAYOUT["FONT_MAPS"]))

    def test_backend_tiles_are_what_the_lamp_shows_in_each_font(self):
        # The tiles of the card (preview_gradient_modes's font_previews):
        # the lamp's own frame in each font, in its mode, colors, angle and
        # scroll position.
        colors = [(255, 0, 0), (0, 128, 255), (250, 220, 10)]
        for case in (
            {"_mode": "Letter Gradient", "_custom_text": "Hi 12", "_alignment": "right"},
            {"_mode": "Angle Gradient", "_angle": 37, "_custom_text": "HELLO WORLD", "_scroll_offset": 7},
            {"_mode": "Row Gradient", "_custom_text": "W:", "_background_color": (0, 0, 40)},
        ):
            tiles = Lamp(_text_colors=colors, **case).font_previews()
            self.assertEqual(list(tiles), list(LAYOUT["FONT_MAPS"]))
            for font, tile in tiles.items():
                with self.subTest(font=font, **case):
                    random.seed(7)
                    expected = lamp_frame(_text_colors=colors, _font=font, **case)
                    self.assertEqual([COLOR_UTILS["rgb_to_hex"](tuple(c)) for c in tile], expected)

    def test_backend_tiles_show_the_text_over_a_whole_panel(self):
        # The whole panel (or a clock) hides the text: the tiles still show
        # it, in the text mode the lamp comes back to; the lamp's font stays.
        lamp = Lamp(_full_panel=True, _mode="Clock", _matrix_mode="Column Gradient",
                    _custom_text="AB", _font="fat")
        tiles = lamp.font_previews()
        self.assertEqual((lamp._font, lamp._full_panel), ("fat", True))
        expected = lamp_frame(_mode="Column Gradient", _custom_text="AB", _font="basic")
        self.assertEqual([COLOR_UTILS["rgb_to_hex"](tuple(c)) for c in tiles["basic"]], expected)

    @unittest.skipUnless(shutil.which("node"), "Node is required for the JS parity")
    def test_tiles_light_the_lamp_s_pixels(self):
        texts = ["HI", "Abc 123", "W:12!", "Hello world", "Noël 21°C", "ÉTÉ ça", "ř’ł €œ", "a☃b"]
        alignments = ["left", "center", "right"]
        script = (
            f"import {{fontFrame}} from {json.dumps((self.WWW / 'font-frame.js').as_uri())};"
            f"const maps = {json.dumps(LAYOUT['FONT_MAPS'])};"
            f"const metrics = {json.dumps(LAYOUT['FONT_METRICS'])};"
            "const out = {};"
            f"for (const font in maps) for (const text of {json.dumps(texts)})"
            f" for (const alignment of {json.dumps(alignments)}) {{"
            " const f = fontFrame(maps[font], metrics[font], text, [[255, 0, 0]], { alignment });"
            " out[[font, text, alignment].join('|')] = { lit: f.colorData.flatMap((c, i) => c[0] ? [i] : []), fits: f.fits };"
            "}"
            "process.stdout.write(JSON.stringify(out));"
        )
        # Through stdin: the fonts make it too long for a command line.
        result = subprocess.run(
            [shutil.which("node"), "--input-type=module"],
            input=script, text=True, encoding="utf-8", capture_output=True, check=True,
        )
        tiles = json.loads(result.stdout)
        for font in LAYOUT["FONT_MAPS"]:
            for text in texts:
                for alignment in alignments:
                    with self.subTest(font=font, text=text, alignment=alignment):
                        frame = lamp_frame(_font=font, _custom_text=text, _alignment=alignment)
                        lamp = {index for index, color in enumerate(frame) if color != "#000000"}
                        tile = tiles["|".join((font, text, alignment))]
                        # The tile is top row first, the lamp bottom row first.
                        shown = {(4 - i // 20) * 20 + i % 20 for i in tile["lit"]}
                        self.assertEqual(shown, lamp)


if __name__ == "__main__":
    unittest.main()
