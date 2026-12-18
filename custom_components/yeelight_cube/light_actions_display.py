"""The light's public API for what it displays: content, render modes, text, freeze.

Owns DisplayActionsMixin: what the content mode, display mode, text and
palette controls do (select.py, text.py), the scroll and gradient angle
controls, and the display actions (light_services_display: the gradient
previews, custom text, text colours, drawings, the display mode, solid
colour, full panel, preview adjustments, freeze_display, and
save_state / restore_state).
Part of light_actions.ActionsMixin, the light's public API; used only as a
mixin of :class:`YeelightCubeLight` (light.py).
"""
from __future__ import annotations

import asyncio
import base64
import logging
import time
from .preview_listeners import existing_preview_listeners, light_preview_listeners
from .const import (
    LAMP_MODES,
    MATRIX_DISPLAY_MODES,
    DEFAULT_MATRIX_DISPLAY_MODE,
    MODE_CLOCK,
    MODE_NATIVE_EFFECT,
    MODE_RANDOM_COLORS,
    MODE_REPEATING_COLORS,
    PANEL_FULL_CHAR,
    TEXT_RENDER_MODES,
    display_mode_name,
)
from .effect_catalog import NATIVE_CLOCK_APPLY, NATIVE_CLOCK_EFFECT_ID
from .color_adjustments import ADJUSTMENT_RANGES
from .errors import invalid
from .layout import FONT_MAPS, TOTAL_ROWS

_LOGGER = logging.getLogger(__name__)


# The text modes preview_gradient_modes draws.
GRADIENT_PREVIEW_MODES = (
    "Solid Color",
    "Letter Gradient",
    "Column Gradient",
    "Row Gradient",
    "Angle Gradient",
    "Radial Gradient",
    "Letter Angle Gradient",
    "Letter Vertical Gradient",
    MODE_RANDOM_COLORS,
    MODE_REPEATING_COLORS,
)


class DisplayActionsMixin:
    """The light's display actions (light_actions_display.py)."""

    # ── Content and display mode (select.py, text.py) ───────────────────
    async def async_select_content_mode(self, option: str) -> None:
        """The content mode select: Matrix (its last render mode), a lamp
        mode, or Music Flow."""
        if self._mode in MATRIX_DISPLAY_MODES:
            self._enter_mode(matrix_mode=self._mode)
        if option == "Music Flow":
            # Music Flow is the device's built-in microphone renderer, not a
            # matrix mode. Turning it on suppresses matrix content until another
            # content mode is selected (which exits it via async_apply_display_mode).
            # It is sent to the lamp directly, outside the display queue's
            # off-lamp rule: refused like the native-effect action.
            if getattr(self, "is_cube_matrix", False):  # no microphone
                raise invalid("unknown_option", option=option)
            if not self.can_take_commands():
                raise invalid("lamp_off")
            await self.async_set_music_flow(True)
            self._notify("content_mode", "music_flow_effect")
            if self.hass is not None:
                self.async_write_ha_state()
            return
        if option == MODE_CLOCK and (check := getattr(self, "check_clock_allowed", None)):
            check()
        if option == "Matrix":
            matrix_mode = self._matrix_mode
            if matrix_mode not in MATRIX_DISPLAY_MODES or (
                matrix_mode == "Custom Draw" and not self._custom_pixels
            ):
                matrix_mode = DEFAULT_MATRIX_DISPLAY_MODE
            self._enter_mode(
                matrix_mode, matrix_mode=matrix_mode,
                custom_draw=matrix_mode == "Custom Draw" and bool(self._custom_pixels),
            )
        else:
            self._enter_mode(option, custom_draw=False)
        await self.async_apply_display_mode(update_type="color_change")
        self._notify("content_mode", "display_mode", "pixel_art")
        # Speed and intensity follow the mode (what the lamp shows reads them or not).
        self.write_effect_settings()
        # Keep native-effect helper entities in sync so their UI reflects the
        # current selection when switching into Native Effect content mode.
        if option == MODE_NATIVE_EFFECT:
            self._notify("native_effect", "native_effect_direction")
        if self.hass is not None:
            self.async_write_ha_state()

    async def async_select_display_mode(self, option: str) -> None:
        """The display mode select: a Matrix render mode (Custom Draw shows
        the drawing, if there is one; another mode leaves it)."""
        self._enter_mode(option, matrix_mode=option)
        if option == "Custom Draw":
            self._enter_mode(custom_draw=bool(self._custom_pixels))
        else:
            self._enter_mode(custom_draw=False)
            self._custom_pixels = None
            # Switching to a text mode clears pixel art selection
            self._active_pixel_art_name = None
            self._notify("pixel_art")
        await self.async_apply_display_mode(update_type="color_change")
        self._notify("content_mode")

    async def async_set_text_input(self, value: str) -> None:
        """The display text control: the text replaces the drawing."""
        await self.set_custom_text(value)
        # Disable pixel art mode — text takes priority
        self._custom_pixels = None
        self._enter_mode(custom_draw=False)
        self._active_pixel_art_name = None
        # Leaving pixel-art (Custom Draw) for text: restore a valid text render
        # mode so the renderer doesn't fall through all branches and blank the
        # panel, and the mode-select entity stays consistent.
        if self._mode == "Custom Draw":
            self._enter_mode("Solid Color", matrix_mode="Solid Color")
            self._notify("display_mode")
        # The pixel art select deselects.
        self._notify("pixel_art")
        await self.async_apply_display_mode()

    async def async_apply_palette_colors(self, colors) -> None:
        """The palette select: its colors for the text modes, which leave the
        drawing."""
        self._text_colors = colors
        if self._text_colors:
            self._rgb_color = self._text_colors[0]
        self._custom_pixels = None
        self._enter_mode(custom_draw=False)
        self._active_pixel_art_name = None
        self._notify("pixel_art")
        # Route every palette change through the display state machine. This
        # lets Music Flow exit cleanly before the text mode activates
        # direct matrix mode and keeps the switch/device state synchronized.
        await self.async_apply_display_mode(update_type="color_change")

    def set_scroll_enabled(self, enabled: bool) -> None:
        """The scroll switch: a text wider than the matrix scrolls (now, when
        it is and the lamp is on: a lamp that is off is not lit by its first
        step; turning it on draws the text, which starts the scroll)."""
        self._scroll_enabled = enabled
        if enabled:
            if self._max_scroll_offset > 0 and self._is_on:
                self._set_scrolling(True)
                self.start_scroll_timer()
        else:
            self._set_scrolling(False)
            self.stop_scroll_timer()

    async def async_set_scroll(self, enabled: bool | None = None, interval: float | None = None) -> None:
        """set_scroll: whether a text wider than the matrix scrolls (the
        Text scroll switch) and its seconds per step (the Text scroll:
        Interval number), either or both; their entities follow."""
        if interval is not None:
            self._scroll_interval = round(float(interval), 2)
            self._notify("scroll_speed")
            await self.async_restart_scroll()
        if enabled is not None and bool(enabled) != self._scroll_enabled:
            self.set_scroll_enabled(bool(enabled))
            self._notify("scroll_enabled")
        if self.hass is not None:
            self.async_schedule_update_ha_state()

    async def async_restart_scroll(self) -> None:
        """A new scroll interval takes effect at once while the text scrolls."""
        if self._is_scrolling:
            self.start_scroll_timer()

    async def async_set_gradient_angle_value(self, value: float) -> None:
        """The gradient angle slider."""
        self._angle = value
        await self.async_apply_display_mode(update_type="color_change")

    def redraw_in_background(self, name: str) -> None:
        """Re-render (the lamp's adjustments) without holding up the caller."""
        self._create_tracked_task(self.async_apply_display_mode(), name=f"{name}_{self._ip}")

    # ── Display actions (light_services_display) ────────────────────────
    def text_scrolls(self) -> bool:
        """Whether the lamp's text is wider than the columns it is drawn in
        (the lamp's, or a Cube Matrix's Matrix modules: _text_lanes), so it
        scrolls while scrolling is on; as the lamp draws it (gradient_preview,
        light_render.calculate_text_offset). The cards' text settings read it
        (a text that fits: no scroll; one that scrolls: no alignment)."""
        text = self._custom_text or ""
        if not text:
            return False
        width = sum(self._char_advance(letter) for letter in text) - 1
        lanes = self._text_lanes()
        return width > (len(lanes) if lanes else self._shown_columns())

    def gradient_preview(self, mode: str) -> list:
        """The lamp's frame (device_profile.pixels colors) in ``mode`` from its current text, colors,
        angle and background: the lamp's own text-mode frame
        (_text_mode_frame), without the orientation flip (the cards apply
        it)."""
        # The full panel: one virtual character covering every pixel, as on
        # the lamp. Within the columns the lamp shows (a Cube Matrix with
        # fewer blocks).
        columns = self._shown_columns()
        lanes = None
        if self._full_panel:
            text, width, offset = PANEL_FULL_CHAR, columns, 0
        else:
            text = self._custom_text or ""
            width = sum(self._char_advance(letter) for letter in text) - 1
            # A Cube Matrix's Matrix modules only (light_render._text_lanes).
            lanes = self._text_lanes()
            offset = self.text_offset(width, len(lanes) if lanes else columns) if text else 0
        if text:
            frame = self._text_mode_frame(
                mode, text, self._text_colors, self._angle, offset, width, lanes=lanes,
            )
        else:
            frame = [None] * (self._panel_width() * TOTAL_ROWS)
        background = self._background_color
        return [background if color is None else color for color in frame]

    def gradient_previews(self) -> dict:
        """preview_gradient_modes's event: every text mode's preview."""
        return {
            mode: [list(color) for color in self.gradient_preview(mode)]
            for mode in GRADIENT_PREVIEW_MODES
        }

    def font_previews(self) -> dict:
        """The Gradient card's font tiles: the lamp's text in each font, as
        the lamp draws it now (its text mode, colors, angle, background and
        scroll position). The text itself even when the lamp shows the whole
        panel, so the fonts can be compared."""
        mode = next(
            (m for m in (self._mode, self._matrix_mode) if m in GRADIENT_PREVIEW_MODES),
            "Solid Color",
        )
        font, full_panel = self._font, self._full_panel
        try:
            self._full_panel = False
            previews = {}
            for key in FONT_MAPS:
                self._font = key
                previews[key] = [list(color) for color in self.gradient_preview(mode)]
            return previews
        finally:
            self._font, self._full_panel = font, full_panel

    def preview_details(self) -> dict:
        """What preview_gradient_modes's event tells besides the previews."""
        return {
            "text": self._custom_text,
            "angle": self._angle,
            "brightness": self._brightness,
            "full_panel": self._full_panel,
        }

    def text_previews_payload(self, modes: bool = True, fonts: bool = True) -> dict:
        """The Text card's tiles as the lamp shows them now (its text,
        colors, angle, background and scroll position): every text mode's
        frame (``modes``) and every font's (``fonts``), with what they were
        drawn from. preview_gradient_modes's event, and the cards'
        subscription (add_text_preview_listener: yeelight_cube/text_previews)."""
        return {
            "entity_id": self.entity_id,
            "previews": self.gradient_previews() if modes else {},
            "rows": TOTAL_ROWS,
            "cols": self.frame_width,
            # The font selector's tiles, drawn the same way.
            "font_previews": self.font_previews() if fonts else {},
            **self.preview_details(),
        }

    def text_previews_for_listeners(self) -> dict:
        """text_previews_payload with what the listening cards show (the
        modes, the fonts, or both): nothing drawn that no card shows."""
        listeners = existing_preview_listeners(self, "text")
        wanted = listeners.options() if listeners is not None else []
        return self.text_previews_payload(
            modes=any(options.get("modes", True) for options in wanted),
            fonts=any(options.get("fonts", True) for options in wanted),
        )

    def add_text_preview_listener(self, listener, on_end=None, *, modes: bool = True, fonts: bool = True):
        """Call ``listener(payload)`` (text_previews_for_listeners) at the
        steps of a scrolling text and when asked (refresh_text_previews), so
        the Text card's tiles follow the lamp; ``modes`` / ``fonts``: what
        the card shows. Returns what stops it. When the light is removed, the
        listener is dropped and ``on_end()`` called (preview_listeners)."""
        return light_preview_listeners(self, "text").add(listener, on_end, modes=modes, fonts=fonts)

    def refresh_text_previews(self) -> None:
        """The Text card's tiles now, to the cards listening (a card asks
        after a change: yeelight_cube/text_previews/refresh)."""
        self._send_text_previews_now()

    async def async_show_custom_text(self, text: str) -> None:
        """set_custom_text: the text replaces the drawing (kept for later
        while the lamp shows its clock or an effect)."""
        _LOGGER.debug("[SET_TEXT] Setting custom text to: '%s' for entity %s", text, self.entity_id)
        self._custom_text = text
        self._custom_pixels = None
        self._enter_mode(custom_draw=False)
        self._active_pixel_art_name = None
        if self._text_waits_for_matrix():
            # The lamp shows its built-in clock / native effect: the text
            # is kept for when it shows text again (call save_state first
            # to show it over the clock, restore_state to come back).
            self._notify("text_input")
            if self.hass is not None:
                self.async_schedule_update_ha_state()
            _LOGGER.debug(
                "[SET_TEXT] %s shows %s: text kept for later", self.entity_id, self._mode,
            )
            return
        # Leaving pixel-art (Custom Draw) for text: restore a valid text
        # render mode so the mode-select entity and renderer stay consistent
        # -- otherwise _mode lingers as "Custom Draw" and the text render
        # would blank the panel (see TEXT_RENDER_MODES safety net).
        if self._mode not in TEXT_RENDER_MODES:
            self._enter_mode("Solid Color", matrix_mode="Solid Color")
            self._notify("display_mode")
        self._notify("text_input", "pixel_art")
        if self.hass is not None:
            self.async_schedule_update_ha_state()
        self._reset_scroll()
        self.stop_scroll_timer()
        await self.async_apply_display_mode(update_type="text_change")
        _LOGGER.debug("[SET_TEXT] Display mode applied successfully for entity %s", self.entity_id)

    async def async_set_gradient_angle(self, angle: float) -> None:
        """set_angle."""
        self._angle = angle
        # Push angle to HA state immediately so the frontend card's set hass()
        # detects the change and can reload previews without waiting for the
        # next polling cycle (~30s).  Must happen BEFORE the slow hardware
        # command so the JS card sees the new angle right away.
        self.async_schedule_update_ha_state()
        await self.async_apply_display_mode(update_type="color_change")
        self._notify("angle")

    async def async_set_text_colors(self, colors: list, update_type: str = "color_change") -> None:
        """set_text_colors and load_palette (``update_type`` pixel_art)."""
        self._text_colors = colors
        if self._text_colors:
            self._rgb_color = self._text_colors[0]
        # Published at once: the previews that draw the colors (effects and
        # clock in the Palette color mode) follow them without waiting for
        # the lamp, which may take a while (queued commands, a music mode
        # starting) or refuse.
        if self.hass is not None:
            self.async_write_ha_state()
        await self.async_apply_display_mode(update_type=update_type)
        # Push the updated state so consumers watching the `text_colors`
        # attribute (e.g. the gradient card's live preview) refresh
        # immediately.
        if self.hass is not None:
            self.async_schedule_update_ha_state()

    async def async_set_background_color(self, color) -> None:
        """set_background_color: the color around the text (and of the
        pixels a text mode leaves out), redrawn at once."""
        self._background_color = tuple(color)
        # Published at once: the previews drawing it follow.
        if self.hass is not None:
            self.async_write_ha_state()
        await self.async_apply_display_mode(update_type="color_change")
        if self.hass is not None:
            self.async_schedule_update_ha_state()

    async def async_show_drawing(self, custom_pixels: list) -> None:
        """display_image: the image as the lamp's drawing."""
        self._custom_pixels = custom_pixels
        self._enter_mode("Custom Draw", matrix_mode="Custom Draw", custom_draw=True)
        # An image, not one of the pixel arts (the Pixel Art select).
        self._active_pixel_art_name = None
        self._reset_scroll()
        await self.async_apply_display_mode(update_type="pixel_art")
        self._notify("display_mode", "content_mode", "pixel_art")

    async def async_set_display_mode(self, mode: str, full_panel=None) -> None:
        """set_mode: a Matrix render mode or a lamp mode (and full_panel when
        given)."""
        mode = display_mode_name(mode)
        if full_panel is not None:
            self._full_panel = full_panel
            _LOGGER.debug("[set_mode] Also setting full_panel to %s", full_panel)
        if mode == MODE_CLOCK and (check := getattr(self, "check_clock_allowed", None)):
            check()
        if mode in MATRIX_DISPLAY_MODES:
            self._enter_mode(mode, matrix_mode=mode)
        if mode == "Custom Draw":
            self._enter_mode(custom_draw=True)
        elif mode in LAMP_MODES:
            self._enter_mode(mode, custom_draw=False)
        else:
            self._enter_mode(custom_draw=False)
            self._custom_pixels = None
        await self.async_apply_display_mode(update_type="color_change")
        self._notify("display_mode", "content_mode")
        # Speed and intensity follow the mode (what the lamp shows reads them or not).
        self.write_effect_settings()
        # Keep native-effect helper entities in sync.
        if mode == MODE_NATIVE_EFFECT:
            self._notify("native_effect", "native_effect_direction")

    async def async_set_solid_color(self, rgb_color: tuple) -> None:
        """set_solid_color."""
        # Rendering reads colors from _text_colors, not _rgb_color — set
        # both so the new color is actually visible on the lamp.
        self._text_colors = [rgb_color]
        self._rgb_color = rgb_color
        await self.async_apply_display_mode(update_type="color_change")
        if self.hass is not None:
            self.async_schedule_update_ha_state()

    async def async_set_full_panel(self, full_panel: bool) -> None:
        """set_full_panel."""
        _LOGGER.debug(
            "[PANEL] [%s] Setting full_panel=%s (was %s)", self._ip, full_panel, self._full_panel
        )
        self._full_panel = full_panel
        # When enabling panel mode, deactivate custom draw so the display
        # switches back to the text/gradient rendering path.  The pixel art
        # branch in _apply_display_mode_internal would otherwise take
        # priority and ignore full_panel entirely.
        if full_panel:
            self._enter_mode(custom_draw=False)
            self._custom_pixels = None
        self.async_schedule_update_ha_state()
        await self.async_apply_display_mode(update_type="color_change")

    def set_preview_adjustments(self, data) -> None:
        """set_preview_adjustments: the given color adjustments (the others
        as they are), within their ranges; redrawn in the background."""
        values = {
            key: max(low, min(high, int(data.get(key, getattr(self, f"_preview_{key}")))))
            for key, (low, high) in ADJUSTMENT_RANGES.items()
        }
        for key, value in values.items():
            setattr(self, f"_preview_{key}", value)
        if self.hass is not None:
            self.async_schedule_update_ha_state()
        self._notify("preview_adjustments")
        self.redraw_in_background("yeelight_cube_apply_preview_adjustments")

    def _freeze_params(self) -> list:
        """The command freezing what the lamp shows itself (freeze_display)."""
        if self._mode == MODE_CLOCK:
            data = base64.b64encode(self._native_clock_data_bytes()).decode("ascii")
            return [
                NATIVE_CLOCK_EFFECT_ID,
                self._native_clock_style,
                NATIVE_CLOCK_APPLY,
                {"mode": NATIVE_CLOCK_EFFECT_ID, "mixer": 64, "data": data},
            ]
        return [64, 0, 4, {"mode": 64}]

    def can_freeze_display(self) -> bool:
        """Whether freeze_display applies: the lamp is on and shows a native
        effect or the clock (its own, streamed, or a Cube Matrix's over
        Matter). Text, a drawing or Music Flow have no frame to hold, and a
        lamp that is off would be lit by the freeze command."""
        return bool(self._is_on) and self._mode in LAMP_MODES and not self._music_flow_enabled

    async def async_freeze_display(self) -> None:
        """freeze_display: the panel holds its current frame.

        Native effects freeze via the renderer's freeze-frame command
        ([64, 0, 4, {mode: 64}]). The lamp's clock instead re-sends its
        current command with the freeze mixer (64) -- sending mode 64 to the
        clock shows a full-panel effect, not the frozen clock face. A Cube
        Matrix has neither: what it shows itself over Matter is replaced by a
        still drawing of the held frame (light_matrix.async_matrix_freeze),
        and a streamed effect stops being sent. Resume is client-driven: the
        cards re-apply the current effect / clock mode (i.e. resend the last
        command)."""
        if not self.can_freeze_display():
            raise invalid("freeze_needs_effect", name=self._lamp_name)
        params = self._freeze_params()
        is_clock = self._mode == MODE_CLOCK
        # Capture the background phase at freeze time so the preview holds
        # that exact frame; sampling later would freeze on a stale frame.
        self._display_frozen_at = time.time()

        # Studio: the stream pauses (light_studio) and the lamp holds the
        # frame it was last sent; no command.
        if self.studio_streaming():
            self._set_display_frozen(True)
            self.async_write_ha_state()
            self._notify_camera_preview()
            return

        # A Cube Matrix showing its own effect or clock over Matter: the
        # held frame as its drawing (light_matrix).
        if self.matrix_freezes():
            if await self._execute_hardware_op(self.async_matrix_freeze, "freeze_display") is False:
                return
            self.async_write_ha_state()
            self._notify_camera_preview()
            return

        async def _do_send():
            self._lamp_client.close_fast_socket()
            # The clock activation is socket-timing sensitive; give the
            # fresh socket the same brief settle it uses in _activate_native_clock.
            if is_clock:
                await asyncio.sleep(0.1)
            await self._lamp_client.send_raw_command("set_fx_effect", params)

        if await self._execute_hardware_op(_do_send, "freeze_display") is False:
            # Not reached or refused (named on the cards): nothing is held.
            return
        # Track the freeze so the fake camera holds the background frame
        # (clock digits keep rendering live). Cleared by the next re-apply.
        self._set_display_frozen(True)
        self.async_write_ha_state()
        self._notify_camera_preview()

    def save_display_state(self) -> None:
        """save_state."""
        self._save_display_state()

    async def async_restore_saved_state(self) -> bool:
        """restore_state: the state save_state kept, shown again (False when
        none was saved)."""
        if not self._restore_display_state():
            return False
        if self.hass is not None:
            self.async_schedule_update_ha_state()
        music_flow = getattr(self, "_saved_display_music_flow", False)
        if music_flow and not self._music_flow_enabled:
            # Music Flow ran when it was saved (what was shown since ended
            # it): it runs again, with its restored effect; it draws itself.
            await self.async_set_music_flow(True)
            return True
        if self._music_flow_enabled and not music_flow:
            # Started since: it stops, and the saved content is drawn.
            await self.async_set_music_flow(False, restore_display=False)
        await self.async_apply_display_mode(update_type="color_change")
        # The rotation that ran when the state was saved runs again.
        await self._async_resume_display_rotation()
        return True
