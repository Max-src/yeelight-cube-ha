"""The bundled fonts (layout.FONT_MAPS): characters never touch, and Fat keeps
its two-pixel strokes."""

import unittest

from tests.test_text_modes import LAYOUT

FONT_MAPS = LAYOUT["FONT_MAPS"]
char_advance = LAYOUT["char_advance"]
glyph_for = LAYOUT["glyph_for"]


def _columns(glyph):
    return {position % 20 for position in glyph}


class CharactersNeverTouch(unittest.TestCase):
    def test_every_character_is_followed_by_a_gap_column(self):
        for font, glyphs in FONT_MAPS.items():
            for letter, glyph in glyphs.items():
                if not glyph:
                    continue
                with self.subTest(font=font, letter=letter):
                    self.assertGreaterEqual(char_advance(font, letter, glyph), max(_columns(glyph)) + 2)

    def test_native_letters_are_spaced_like_basic(self):
        native, basic = FONT_MAPS["native"], FONT_MAPS["basic"]
        for letter in "MWil!.,'|&":
            with self.subTest(letter=letter):
                self.assertEqual(
                    char_advance("native", letter, native[letter]),
                    char_advance("basic", letter, basic[letter]),
                )

    def test_native_clock_spacing_is_unchanged(self):
        native = FONT_MAPS["native"]
        for digit in "0123456789":
            self.assertEqual(char_advance("native", digit, native[digit]), 4, digit)
        self.assertEqual(char_advance("native", ":", native[":"]), 2)
        self.assertEqual(char_advance("native", ".", native["."]), 2)

    def test_no_printable_character_is_blank(self):
        for font, glyphs in FONT_MAPS.items():
            for letter in map(chr, range(33, 127)):
                with self.subTest(font=font, letter=letter):
                    self.assertTrue(glyphs.get(letter), "draws nothing")

    def test_no_two_characters_look_the_same(self):
        """Fat (capitals for small letters) and every font: a shape stands for
        one character (or a capital and its small letter)."""
        for font, glyphs in FONT_MAPS.items():
            seen = {}
            for letter in map(chr, range(33, 127)):
                shape = tuple(sorted(glyphs[letter]))
                other = seen.setdefault(shape, letter)
                if other != letter and other.lower() != letter.lower():
                    with self.subTest(font=font, letter=letter):
                        self.assertIn((font, other + letter), KNOWN_LOOKALIKES)


class AccentedLetters(unittest.TestCase):
    SMALL = "àáâãäåèéêëìíîïñòóôõöùúûüýÿ"

    def test_every_accented_letter_and_sign_is_drawn(self):
        for font, glyphs in FONT_MAPS.items():
            for letter in self.SMALL + self.SMALL.upper() + "çÇøØæœÆŒß°€£¿¡’‘“”„–—łŁđĐıčęşž":
                with self.subTest(font=font, letter=letter):
                    glyph = glyph_for(glyphs, letter)
                    self.assertTrue(glyph)
                    self.assertTrue(all(0 <= at < 100 for at in glyph))
            self.assertIsNone(glyph_for(glyphs, "☃"))
            self.assertIsNone(glyph_for(glyphs, "≠"))  # not an "="

    def test_capitals_fat_and_wide_are_plain(self):
        for font, glyphs in FONT_MAPS.items():
            self.assertEqual(glyph_for(glyphs, "É"), glyphs["E"], font)
        for font in ("fat", "wide"):
            self.assertEqual(glyph_for(FONT_MAPS[font], "é"), FONT_MAPS[font]["e"], font)

    def test_an_accented_letter_looks_like_no_other_character(self):
        for font in set(FONT_MAPS) - {"fat", "wide"}:
            glyphs = FONT_MAPS[font]
            shapes = {letter: tuple(sorted(glyphs[letter])) for letter in [*map(chr, range(33, 127)), *self.SMALL]}
            for letter in self.SMALL:
                same = [other for other, shape in shapes.items() if shape == shapes[letter] and other != letter]
                with self.subTest(font=font, letter=letter):
                    # The ring and the circumflex are one mark.
                    self.assertIn(same, ([], ["å"], ["â"]))

    def test_a_text_to_display_keeps_its_accents_together(self):
        self.assertEqual(LAYOUT["drawable_text"]("Noe\u0308l"), "No\u00ebl")
        self.assertEqual(LAYOUT["drawable_text"](""), " ")


# Pairs left as they are (review of 5 Dec 2026): 0/O in the 3-column fonts
# (and Micro).
KNOWN_LOOKALIKES = {("basic", "0O"), ("native", "0O"), ("compact", "0O"), ("micro", "0O")}


class FatStrokes(unittest.TestCase):
    def test_edge_strokes_are_two_pixels_wide(self):
        """A lit pixel in a glyph's first or last column always has a lit
        neighbour inside it, so no capital or digit has a thin outer stroke."""
        fat = FONT_MAPS["fat"]
        for letter in "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789":
            glyph = set(fat[letter])
            first, last = min(_columns(glyph)), max(_columns(glyph))
            for position in glyph:
                row, column = divmod(position, 20)
                with self.subTest(letter=letter, row=row, column=column):
                    if column == first:
                        self.assertIn(position + 1, glyph)
                    if column == last:
                        self.assertIn(position - 1, glyph)

    def test_lowercase_redrawn_letters_match_their_capitals(self):
        fat = FONT_MAPS["fat"]
        for letter in "cgmnoqstwxy":
            self.assertEqual(sorted(fat[letter]), sorted(fat[letter.upper()]), letter)


if __name__ == "__main__":
    unittest.main()
