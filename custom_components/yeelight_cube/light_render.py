"""Matrix rendering for the Yeelight Cube light entity.

Extracted from light.py as a mixin.  Turns the current mode/text/colors into
the lamp's frame (device_profile.pixels: 100 pixels, 20 columns, for a Cube
Lite and a Cube Matrix of up to 4 modules; 5 columns a module for a longer
Cube Matrix): the mode router (:meth:`_apply_display_mode_internal`), letter
and pixel placement, gradient/offset maths and orientation flips.  Reads/writes
state via ``self``; used only as a mixin.
"""
import logging
import math
import random
import zlib
import traceback

from homeassistant.exceptions import HomeAssistantError  # type: ignore

from .color_utils import rgb_to_hex
from .device_profile import MODULE_SIZE
from .lamp_protocol import is_connection_error, is_quota_error
from .const import (
    DEFAULT_DEVICE_ORIENTATION,
    MODE_CLOCK,
    MODE_NATIVE_EFFECT,
    MODE_RANDOM_COLORS,
    MODE_REPEATING_COLORS,
    ORIENTATION_NORMAL,
    PANEL_FULL_CHAR,
    SCROLL_BOUNCE,
    SCROLL_LOOP,
    SCROLL_REENTER,
    SCROLL_LOOP_GAP,
    TEXT_RENDER_MODES,
)
from .layout import FONT_MAPS, Layout, Module, TOTAL_COLUMNS, TOTAL_ROWS, char_advance, glyph_cells, glyph_for

_LOGGER = logging.getLogger(__name__)

# (font, character) pairs already reported as having no glyph.
_MISSING_GLYPHS: set = set()


def resized_layout(layout, width: int):
    """``layout`` (one module per pixel) for a panel ``width`` columns wide:
    each pixel kept at its row and column, the new ones black (the lamp's
    module list changed, light_matrix_settings)."""
    modules = layout.device_layout
    old_width = max(1, len(modules) // TOTAL_ROWS)
    resized = []
    for row in range(TOTAL_ROWS):
        for col in range(width):
            index = row * old_width + col
            resized.append(
                modules[index] if col < old_width and index < len(modules)
                else Module("1x1", ["#000000"])
            )
    return Layout(resized)


def fit_frame(frame, width: int) -> list:
    """A lamp-order frame on a panel ``width`` columns wide: as it is when
    it already is; else (one drawn 20 columns wide, or wider) each row
    placed from column 0, the columns past it black, cropped to ``width``."""
    frame = list(frame)
    pixels = width * TOTAL_ROWS
    if len(frame) == pixels or len(frame) % TOTAL_ROWS:
        return frame
    source = len(frame) // TOTAL_ROWS
    black = (0, 0, 0)
    return [
        frame[row * source + col] if col < source else black
        for row in range(TOTAL_ROWS) for col in range(width)
    ]


class MatrixRenderMixin:
    """Render text / gradients / pixel-art into the lamp's frame (5 rows,
    device_profile.width columns)."""

    @property
    def _layout(self):
        """The frame's modules, one per pixel: as many as the lamp's frame
        has (device_profile.pixels), so they follow its module list."""
        layout = self._frame_layout
        width = self._panel_width()
        if len(layout.device_layout) != width * TOTAL_ROWS:
            layout = self._frame_layout = resized_layout(layout, width)
        return layout

    @_layout.setter
    def _layout(self, layout) -> None:
        self._frame_layout = layout

    def _init_render_state(self) -> None:
        """What the text and drawing modes render, and how the lamp is
        mounted. Called by YeelightCubeLight.__init__."""
        # 20 x 5 to start with; resized to the lamp's frame when it is wider
        # (the _layout property).
        self._layout = Layout([Module("1x1") for _ in range(TOTAL_COLUMNS * TOTAL_ROWS)])
        self._custom_text = "HELLO"
        self._text_colors = [(255, 0, 0), (0, 0, 255)]  # [solid/gradient start, gradient end]
        # Custom Draw mode: the drawing's pixels (_custom_draw_active, in
        # light_state: whether it is the content shown).
        self._custom_pixels = None
        self._full_panel = False  # Whether to apply gradients to whole panel instead of just text
        self._angle = 0.0
        self._background_color = (0, 0, 0)
        self._alignment = "center"  # Default alignment is center
        self._font = "basic"  # Font key for FONT_MAPS (use "basic" as default)
        self._orientation = ORIENTATION_NORMAL  # "normal" or "flipped"
        self._device_orientation = DEFAULT_DEVICE_ORIENTATION  # right/down/left/up
        self._rgb_color = (255, 0, 0)  # Default red color for Home Assistant color picker
        # The name of the pixel art shown (the Pixel Art select's choice).
        self._active_pixel_art_name = None


    def text_offset(self, total_text_width: int, total_columns: int = TOTAL_COLUMNS) -> int:
        """Where a text of ``total_text_width`` columns starts within
        ``total_columns``: the scroll position when it is wider, else its
        alignment. Reads the scroll state, changes nothing (the card
        previews use it)."""
        if total_text_width > total_columns:
            # Negative: the text moves left (0 at start; looping after
            # its exit, it comes back from the right: a positive offset).
            first, last = self._scroll_range(total_text_width, total_columns)
            return -max(first, min(self._scroll_offset, last))
        if self._alignment == "center":
            return (total_columns - total_text_width) // 2
        if self._alignment == "right":
            return total_columns - total_text_width
        return 0

    def calculate_text_offset(self, total_text_width: int, total_columns: int = TOTAL_COLUMNS) -> int:
        """text_offset for the text the lamp shows, with its scroll state
        (the range a text wider than the matrix scrolls) updated."""
        first, last = self._scroll_range(total_text_width, total_columns)
        self._min_scroll_offset, self._max_scroll_offset = first, last
        self._scroll_offset = max(first, min(self._scroll_offset, last))
        return self.text_offset(total_text_width, total_columns)

    def _loops(self) -> bool:
        """Whether a text wider than the matrix scrolls as a loop (always
        right to left, repeated after SCROLL_LOOP_GAP columns) rather than
        back and forth."""
        return getattr(self, "_scroll_style", None) == SCROLL_LOOP

    def _scrolls_one_way(self) -> bool:
        """Whether a text wider than the matrix always scrolls right to
        left (a loop, or a loop after its exit), starting again after its
        last position instead of turning back."""
        return getattr(self, "_scroll_style", SCROLL_BOUNCE) != SCROLL_BOUNCE

    def _scroll_range(self, total_text_width: int, total_columns: int) -> tuple:
        """The first and last scroll positions of a text of
        ``total_text_width`` columns within ``total_columns`` ((0, 0): it
        fits, it does not scroll). Bouncing, its end reaches the right
        edge; looping, the step after the last one is the first again (the
        copy after the gap is where the text began); looping after its
        exit, the last one leaves the panel empty and the first shows the
        text's first column on the right edge (it starts at 0, from its
        beginning, as the other styles do)."""
        if total_text_width <= total_columns:
            return 0, 0
        style = getattr(self, "_scroll_style", SCROLL_BOUNCE)
        if style == SCROLL_LOOP:
            return 0, total_text_width + SCROLL_LOOP_GAP - 1
        if style == SCROLL_REENTER:
            return -(total_columns - 1), total_text_width
        return 0, total_text_width - total_columns

    def _end_scroll(self) -> None:
        """What the lamp shows is not a text that scrolls (a drawing, the
        full panel, the background): no scroll timer left redrawing it."""
        self._clear_scroll_range()
        self._set_scrolling(False)
        self.stop_scroll_timer()

    def _flip_position(self, pos, total_columns=None, total_rows=TOTAL_ROWS):
        """
        Flip a linear position index for the matrix if orientation is flipped.
        ``total_columns``: the frame's stride (device_profile.width).
        """
        if self._orientation == ORIENTATION_NORMAL:
            return pos
        if total_columns is None:
            total_columns = self._panel_width()
        # Flip both row and column (180 deg rotation), within the columns the
        # lamp shows (a Cube Matrix with fewer than 4 blocks: device_profile
        # columns); a column it does not show stays where it is.
        row, col = divmod(pos, total_columns)
        shown = min(total_columns, self._shown_columns())
        flipped_row = total_rows - 1 - row
        flipped_col = shown - 1 - col if col < shown else col
        return flipped_row * total_columns + flipped_col

    def _shown_columns(self) -> int:
        """The frame's columns the lamp shows (device_profile.columns: 20 on
        a Cube Lite, 5 a block on a Cube Matrix)."""
        profile = getattr(self, "device_profile", None)
        return getattr(profile, "columns", TOTAL_COLUMNS) or TOTAL_COLUMNS

    def _panel_width(self) -> int:
        """The columns of the panel frames are drawn on, their stride
        (device_profile.width: 20, or a Cube Matrix's of more than 4
        modules)."""
        profile = getattr(self, "device_profile", None)
        return getattr(profile, "width", TOTAL_COLUMNS) or TOTAL_COLUMNS

    def _text_lanes(self) -> list | None:
        """The frame columns a text is laid out on: a Cube Matrix's Matrix
        modules' (a Panel lights as one face, a Spot as one light: a letter
        there cannot be read), in chain order; None when every column shown
        takes it (a Cube Lite, a Cube Matrix of Matrix modules only, or one
        listing none: its factory list). Night 25 Nov: "HI", centred on 30
        columns, fell on the panel and the spot and showed nothing."""
        profile = getattr(self, "device_profile", None)
        layout = getattr(profile, "layout", None) or []
        columns = self._shown_columns()
        matrices = [module for module in layout if module.get("type") == "matrix"]
        if not matrices or len(matrices) == len(layout):
            return None
        lanes = [
            module["column"] + step for module in matrices for step in range(MODULE_SIZE)
            if module["column"] + step < columns
        ]
        return lanes or None

    def text_columns(self) -> int:
        """How many columns a text is laid out and scrolled on: the lamp's,
        or a Cube Matrix's Matrix modules' (_text_lanes)."""
        lanes = self._text_lanes()
        return len(lanes) if lanes else self._shown_columns()

    def _flip_positions(self, positions, total_columns=None, total_rows=TOTAL_ROWS):
        return [self._flip_position(pos, total_columns, total_rows) for pos in positions]

    async def _apply_display_mode_internal(self):
        """Internal method that actually applies the display mode - called by queue processor"""
        # Re-applying anything resumes the display after a freeze_display.
        self._set_display_frozen(False, at=None)
        try:
            if self._mode == MODE_CLOCK:
                self._set_scrolling(False)
                self.stop_scroll_timer()
                await self._activate_native_clock()
                return
            if self._mode == MODE_NATIVE_EFFECT:
                self._set_scrolling(False)
                self.stop_scroll_timer()
                await self._activate_native_effect()
                return

            background_color_hex = rgb_to_hex(self._background_color)
            for module in self._layout.device_layout:
                module.set_colors([background_color_hex])
            # Priority: custom drawing if present and custom_draw_active, else text
            if self._custom_draw_active and self._custom_pixels:
                await self._show_custom_drawing()
                return
            # If not in custom draw mode, clear custom pixels so text/other modes work as expected
            if not self._custom_draw_active:
                self._custom_pixels = None
            if self._custom_text or self._full_panel:
                await self._show_text()
            else:
                await self._show_background()
        except Exception as e:
            # Connection-related errors are expected and handled by the queue processor
            # which schedules retries. Only log at DEBUG to avoid duplicate noise.
            # The queue processor already logs the same error with full context.
            if is_connection_error(e) or is_quota_error(e):
                _LOGGER.debug("[DISPLAY] [%s] Connection error in apply_display_mode (re-raising for retry): %s", self._ip, e)
            elif isinstance(e, HomeAssistantError):
                # Explained by the integration (errors.py), logged by the
                # lamp's queue (light_connection): not unexpected.
                _LOGGER.debug("[DISPLAY] [%s] apply_display_mode failed: %s", self._ip, e)
            else:
                _LOGGER.error("[DISPLAY] [%s] Unexpected error during apply_display_mode: %s", self._ip, e)
            # Re-raise so the queue processor sees the failure and schedules
            # a display retry. Previously this was swallowed here, which meant
            # socket errors from apply() never reached the queue processor.
            raise

    async def _show_custom_drawing(self):
        """_apply_display_mode_internal: the custom drawing (pixel art)."""
        self._end_scroll()
        # Pixel art always uses a black background — missing positions = black
        for module in self._layout.device_layout:
            module.set_colors(["#000000"])
        # Normalize to the frame's positions (show_pixel_art placed
        # them at its stride, device_profile.width):
        #   - positions past the frame are ignored
        #   - last definition of a position wins (later entries override earlier)
        #   - missing positions default to black
        pixel_map = {}
        frame_pixels = len(self._layout.device_layout)
        for px in self._custom_pixels:
            if not isinstance(px, dict):
                continue
            pos = px.get("position")
            color = px.get("color")
            if not isinstance(pos, int) or pos < 0 or pos >= frame_pixels:
                continue
            # Validate and normalize color — must be list/tuple of 3 ints
            if not isinstance(color, (list, tuple)) or len(color) < 3:
                pixel_map[pos] = None  # explicitly black
                continue
            try:
                r, g, b = int(color[0]), int(color[1]), int(color[2])
            except (TypeError, ValueError, IndexError):
                pixel_map[pos] = None
                continue
            pixel_map[pos] = (r, g, b)
        color_groups = {}
        for pos, rgb in pixel_map.items():
            if rgb is None or (rgb[0] == 0 and rgb[1] == 0 and rgb[2] == 0):
                continue  # background (black) already set
            color_hex = rgb_to_hex(rgb)
            color_groups.setdefault(color_hex, []).append(pos)
        for color_hex, positions in color_groups.items():
            self.place_pixels(color_hex, self._flip_positions(positions))
        self._remember_drawing()
        await self.apply()

    async def _show_text(self):
        """_apply_display_mode_internal: the text (or the full panel) in a
        text mode, then the scroll timer started or stopped."""
        # SAFETY NET: the text/gradient renderer below only handles the
        # text render modes.  If we reach here with a non-text mode
        # left over -- e.g. "Custom Draw" after a pixel art was cleared
        # by a text call (set_custom_text sets _custom_draw_active=False
        # but the mode string lingers) -- NONE of the mode branches match
        # and the panel renders all-black.  Normalise any unrecognised
        # mode to "Solid Color" so text is ALWAYS rendered.  This keeps
        # every pixel-art -> text (and similar) transition reliable.
        if self._mode not in TEXT_RENDER_MODES:
            _LOGGER.debug(
                "[DISPLAY] [%s] Normalising non-text mode '%s' -> 'Solid Color' for text render",
                self._ip, self._mode,
            )
            self._enter_mode("Solid Color")
            if self._matrix_mode not in TEXT_RENDER_MODES:
                self._enter_mode(matrix_mode="Solid Color")
        # --- Panel mode override -----------------------------------
        # When full_panel is on, replace the actual text with a single
        # virtual character (PANEL_FULL_CHAR) that covers every pixel
        # on the 5x20 display.  All rendering modes then see one
        # "giant letter" filling the whole panel and work through the
        # normal text rendering path -- no special branches needed.
        if self._full_panel:
            effective_text = PANEL_FULL_CHAR  # single char covering every pixel of the frame
            # The columns the lamp shows (a Cube Matrix with fewer
            # blocks: its gradients span those, not 20).
            total_columns = self._shown_columns()
            total_text_width = total_columns  # fills the shown width
            current_offset = 0  # no alignment shift -- it already covers everything
            self._clear_scroll_range()  # a full panel does not scroll
            _LOGGER.debug(
                "[DISPLAY] [%s] Panel mode: rendering virtual full-panel character "
                "(mode='%s', colors=%s stops)",
                self._ip, self._mode,
                len(self._text_colors) if self._text_colors else 0
            )
        else:
            effective_text = self._custom_text
            # Laid out and scrolled within the columns the lamp shows (a
            # Cube Matrix's Matrix modules: _text_lanes).
            total_columns = self.text_columns()
            total_text_width = sum(self._char_advance(letter) for letter in self._custom_text) - 1
            current_offset = self.calculate_text_offset(total_text_width, total_columns)
        _LOGGER.debug(
            "[DISPLAY] Rendering text: '%s' with mode: '%s' and colors: %s (width %s, offset %s)",
            effective_text, self._mode, self._text_colors, total_text_width, current_offset,
        )
        if not self._text_colors:
            _LOGGER.warning("[DISPLAY] No text colors set! Using default red.")
        
        self._place_frame(self._text_mode_frame(
            self._mode, effective_text, self._text_colors,
            self._angle, current_offset, total_text_width,
            lanes=None if self._full_panel else self._text_lanes(),
        ))

        # Every scroll step comes here: no log per module (up to 100 calls a
        # step, even with debug off); the frame is the light's matrix_colors.
        await self.apply()
        _LOGGER.debug("[DISPLAY] Text apply() completed successfully")
        
        # Start scroll timer if text is longer than display and scrolling is enabled
        if self._max_scroll_offset > 0 and self._scroll_enabled:
            self._set_scrolling(True)
            # One of the scroll's steps keeps its beat (starting the timer
            # again would put the next step one interval after this frame's
            # end). Any other redraw (a new colour, font or style while it
            # scrolls) was a frame of its own: the beat starts again from it,
            # so the next step is never closer to it than the interval.
            beat_frame = getattr(self, "_scroll_frame_due", False)
            self._scroll_frame_due = False
            if self._scroll_timer is None or not beat_frame:
                _LOGGER.debug("[SCROLL] Starting scroll timer for long text (max_offset: %s)", self._max_scroll_offset)
                self.start_scroll_timer()
        else:
            # Stop scrolling if text fits or scrolling is disabled
            self._set_scrolling(False)
            self.stop_scroll_timer()

    async def _show_background(self):
        """_apply_display_mode_internal: the background only."""
        self._end_scroll()
        # No text, no panel mode, no pixel art, no special mode.
        # All modules were already set to background color above.
        # Push that background-only display to the Cube so the lamp
        # actually shows it (e.g., when panel mode is turned OFF with
        # no text set -- without this, the lamp stays on the old display).
        _LOGGER.debug(
            "[DISPLAY] [%s] No content to render "
            "(text='%s', panel=%s, "
            "draw_active=%s, "
            "mode='%s') -- pushing background-only display",
            self._ip, self._custom_text, self._full_panel,
            self._custom_draw_active, self._mode
        )
        await self.apply()

    # The gradient modes' colors when none are set (the others: red).
    _GRADIENT_TEXT_MODES = (
        "Column Gradient", "Row Gradient", "Angle Gradient", "Radial Gradient",
        "Letter Angle Gradient", "Letter Vertical Gradient",
    )

    def _place_frame(self, frame):
        """Light a frame's pixels (device_profile.pixels colors in panel
        order, None: the background), turned round on a flipped lamp."""
        by_color = {}
        for pos, color in enumerate(frame):
            if color is not None:
                by_color.setdefault(rgb_to_hex(tuple(color)), []).append(pos)
        for color_hex, positions in by_color.items():
            self.place_pixels(color_hex, self._flip_positions(positions))

    @staticmethod
    def _repeating_colors(colors):
        """Repeating Colors' sequence (red when none is set; an invalid color:
        red)."""
        return [
            tuple(max(0, min(255, int(c))) for c in color)
            if isinstance(color, (list, tuple)) and len(color) == 3
            else (255, 0, 0)
            for color in (colors or [(255, 0, 0)])
        ]

    @staticmethod
    def _random_colors_rng(text, colors):
        """Random Colors' draw: the same for the same text and colors, so a
        scroll step, a loop's copy or a new brightness keeps each pixel's
        color; another text (or colors) draws again."""
        key = repr((text, [tuple(color) for color in colors]))
        return random.Random(zlib.crc32(key.encode("utf-8")))

    def _text_mode_frame(self, mode, text, colors, angle, offset, text_width, lanes=None):
        """_text_mode_frame_on the frame's columns, or with ``lanes``
        (_text_lanes) on those columns only, as one strip: drawn on a strip
        that wide, each of its columns then placed on its frame column."""
        if not lanes:
            width = self._panel_width()
            return self._looped_text_frame(
                mode, text, colors, angle, offset, text_width,
                width, min(width, self._shown_columns()),
            )
        span = len(lanes)
        strip = self._looped_text_frame(mode, text, colors, angle, offset, text_width, span, span)
        width = self._panel_width()
        frame = [None] * (width * TOTAL_ROWS)
        # Turned round (a flipped text: _place_frame turns the whole frame
        # round), each column is placed where that turn brings it onto the
        # strip turned round, so the letters stay on the Matrix modules.
        turned = self._orientation != ORIENTATION_NORMAL
        shown = min(width, self._shown_columns())
        for row in range(TOTAL_ROWS):
            for lane, column in enumerate(lanes):
                if turned:
                    column = shown - 1 - lanes[span - 1 - lane]
                frame[row * width + column] = strip[row * span + lane]
        return frame

    def _looped_text_frame(self, mode, text, colors, angle, offset, text_width, width, columns):
        """_text_mode_frame_on, and for a text that loops (_loops) wider than
        ``columns``, its copy after the gap too where it shows: the text
        that left on the left comes back from the right."""
        frame = self._text_mode_frame_on(mode, text, colors, angle, offset, text_width, width, columns)
        follow = offset + text_width + SCROLL_LOOP_GAP
        if self._loops() and text_width > columns and follow < columns:
            copy = self._text_mode_frame_on(mode, text, colors, angle, follow, text_width, width, columns)
            frame = [color if color is not None else first for first, color in zip(frame, copy)]
        return frame

    def _text_mode_frame_on(self, mode, text, colors, angle, offset, text_width, width, columns):
        """The frame's pixels (device_profile.pixels) of ``text`` in a text
        mode, before the orientation flip: an RGB tuple where the text
        lights, else None (the background). ``offset`` is the text's first
        column (alignment or scroll) and ``text_width`` its width in columns.
        The glyphs are placed cell by cell (layout.glyph_cells) at the
        frame's stride (device_profile.width). The lamp
        (_apply_display_mode_internal) and the gallery previews
        (preview_gradient_modes) both draw from it. ``width``: the stride;
        ``columns``: the columns shown (device_profile.columns: 15 on a Cube
        Matrix with 3 blocks, 30 with 6), the gradients span them, and
        nothing is drawn past them."""
        frame = [None] * (width * TOTAL_ROWS)
        if not colors:
            colors = (
                [(255, 0, 0), (0, 0, 255)]
                if mode in self._GRADIENT_TEXT_MODES
                else [(255, 0, 0)]
            )
        gradient = self.calculate_multi_gradient_color

        def clamp(color):
            return tuple(min(255, max(0, value)) for value in color)

        def shown(row, col):
            # On the panel, and inside the columns the lamp shows.
            return 0 <= row < TOTAL_ROWS and 0 <= col < columns

        # Each letter: its glyph's cells and the column it starts at.
        start = offset
        letters = []
        for letter in text:
            letters.append((self._glyph_cells(letter), offset))
            offset += self._char_advance(letter)

        if mode == MODE_REPEATING_COLORS:
            # The colors one pixel after another, row by row at the panel's
            # stride, repeated, from the text's first column: the pattern
            # moves with the text (the whole panel: all of it).
            sequence = self._repeating_colors(colors)
            stride = self._panel_width()
            for glyph, letter_offset in letters:
                for row, glyph_col in glyph:
                    col = glyph_col + letter_offset
                    if shown(row, col):
                        frame[row * width + col] = sequence[(row * stride + col - start) % len(sequence)]
            return frame

        if mode == MODE_RANDOM_COLORS:
            # The colors and each letter's pixels in a random order, the
            # same order for the same text (_random_colors_rng): each pixel
            # keeps its color as the text moves.
            rng = self._random_colors_rng(text, colors)
            shuffled = colors[:]
            rng.shuffle(shuffled)
            index = 0
            for glyph, letter_offset in letters:
                cells = sorted(glyph)
                rng.shuffle(cells)
                for row, col in cells:
                    if shown(row, col + letter_offset):
                        frame[row * width + col + letter_offset] = shuffled[index % len(shuffled)]
                    index += 1
            return frame

        if mode in ("Angle Gradient", "Radial Gradient"):
            place = self._panel_gradient_place(mode, angle, columns)
            for glyph, letter_offset in letters:
                for row, glyph_col in glyph:
                    col = glyph_col + letter_offset
                    if shown(row, col):
                        frame[row * width + col] = clamp(
                            gradient(colors, place(row, col) * (len(colors) - 1), len(colors))
                        )
            return frame

        for index, (glyph, letter_offset) in enumerate(letters):
            if mode == "Letter Angle Gradient":
                if not glyph:
                    continue
                place = self._letter_angle_place(glyph, letter_offset, angle)
                for row, glyph_col in glyph:
                    col = glyph_col + letter_offset
                    if shown(row, col):
                        position = place(row, col)
                        frame[row * width + col] = clamp(
                            gradient(colors, position * (len(colors) - 1), len(colors))
                        )
                continue

            letter_width = len({col for _, col in glyph})
            for row, column in glyph:
                if not shown(row, column + letter_offset):
                    continue
                if mode == "Letter Gradient":
                    color = gradient(colors, index, len(text))
                elif mode == "Column Gradient":
                    # Across the text's columns, from its first: the colors
                    # stay on their letters wherever the text is (aligned or
                    # scrolling).
                    color = gradient(colors, column + letter_offset - start, text_width)
                elif mode == "Row Gradient":
                    color = gradient(colors, row, TOTAL_ROWS)
                elif mode == "Letter Vertical Gradient":
                    # Across the letter's columns (a one-column letter: the
                    # middle of the gradient).
                    color = clamp(
                        gradient(colors, (len(colors) - 1) / 2, len(colors))
                        if letter_width == 1
                        else gradient(colors, column, letter_width)
                    )
                elif mode == "Solid Color":
                    color = colors[0]
                else:
                    # Not a text mode: nothing drawn.
                    return frame
                frame[row * width + column + letter_offset] = color
        return frame

    def _panel_gradient_place(self, mode, angle, columns):
        """Angle Gradient and Radial Gradient (_text_mode_frame): a cell's
        place along the gradient across the shown columns, 0 to 1."""
        center_col = (columns - 1) / 2
        center_row = (TOTAL_ROWS - 1) / 2
        if mode == "Angle Gradient":
            dx = math.cos(math.radians(angle))
            dy = math.sin(math.radians(angle))
            projections = [
                col * dx + row * dy
                for col in (-center_col, center_col)
                for row in (-center_row, center_row)
            ]
            low = min(projections)
            span = (max(projections) - low) or 1

            def place(row, col):
                return ((col - center_col) * dx + (row - center_row) * dy - low) / span
        else:
            farthest = math.sqrt(center_col ** 2 + center_row ** 2)

            def place(row, col):
                distance = math.sqrt((col - center_col) ** 2 + (row - center_row) ** 2)
                return distance / farthest if farthest > 0 else 0
        return place

    def _letter_angle_place(self, glyph, letter_offset, angle):
        """Letter Angle Gradient (_text_mode_frame): a cell's place along
        the gradient across one letter's box, 0 to 1. The box is the
        letter's own cells, wherever the letter is: a letter partly past an
        edge of the panel keeps its colors while it scrolls."""
        dx = math.cos(math.radians(angle))
        dy = math.sin(math.radians(angle))
        rows = [row for row, _ in glyph]
        cols = [col + letter_offset for _, col in glyph]
        if len(set(cols)) == 1:
            # A one-column letter: a 3-column, full-height box around it.
            min_row, max_row = 0, TOTAL_ROWS - 1
            min_col, max_col = cols[0] - 1, cols[0] + 1
        else:
            min_row, max_row = min(rows), max(rows)
            min_col, max_col = min(cols), max(cols)
        center_row = (min_row + max_row) / 2
        center_col = (min_col + max_col) / 2
        projections = [
            (col - center_col) * dx + (row - center_row) * dy
            for col in (min_col, max_col)
            for row in (min_row, max_row)
        ]
        low = min(projections)
        span = (max(projections) - low) or 1

        def place(row, col):
            return ((col - center_col) * dx + (row - center_row) * dy - low) / span
        return place

    def _glyph_cells(self, letter: str) -> list:
        """``letter``'s (row, column) cells in the current font (its glyph
        is kept 20 columns wide, layout.glyph_cells); the full-panel
        character: every cell of the panel (device_profile.width columns)."""
        if letter == PANEL_FULL_CHAR:
            width = self._panel_width()
            return [(row, col) for row in range(TOTAL_ROWS) for col in range(width)]
        return glyph_cells(self.get_positions_for_letter(letter))

    def place_pixels(self, color: str, positions):
        
        # Track bad positions and log stack trace
        bad_positions = [pos for pos in positions if pos < 0 or pos >= len(self._layout.device_layout)]
        if bad_positions:
            _LOGGER.error("[PLACE_PIXELS] BAD POSITIONS DETECTED: %s", bad_positions)
            _LOGGER.error("[PLACE_PIXELS] Stack trace:\n%s", ''.join(traceback.format_stack()))
        
        current_colors = [color]
        for pos in positions:
            # (A position out of bounds was logged above.)
            if 0 <= pos < len(self._layout.device_layout):
                if isinstance(self._layout.device_layout[pos], Module):
                    self._layout.device_layout[pos].set_colors(current_colors)
                else:
                    _LOGGER.warning("[PLACE_PIXELS] Position %s is not a Module: %s", pos, type(self._layout.device_layout[pos]))

    def _char_advance(self, letter: str) -> int:
        """Columns to advance the cursor after ``letter`` in the current font.

        Delegates to layout.char_advance so the light renderer, the preview
        service and the camera clock preview all share ONE spacing rule: the
        glyph's width + 1 gap, or for Native's digits a fixed advance.
        """
        return char_advance(self._font, letter, self.get_positions_for_letter(letter))

    def get_positions_for_letter(self, letter: str):
        # Panel mode virtual character: covers the entire 5x20 display
        if letter == PANEL_FULL_CHAR:
            return list(range(TOTAL_COLUMNS * TOTAL_ROWS))
        font_map = FONT_MAPS.get(self._font, FONT_MAPS.get("basic", {}))
        glyph = glyph_for(font_map, letter)
        if glyph is None:
            # A character the font has no glyph for (a space is one, empty):
            # drawn as nothing, reported once (not at every redraw).
            if (self._font, letter) not in _MISSING_GLYPHS:
                _MISSING_GLYPHS.add((self._font, letter))
                _LOGGER.warning("[GET_POSITIONS] No glyph for '%s' in font '%s': not drawn", letter, self._font)
            return []
        return glyph
