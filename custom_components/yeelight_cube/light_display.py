"""The display pipeline of the Yeelight Cube light entity.

Extracted from light.py as a mixin: the display queue
(async_apply_display_mode and its central rules: the off-lamp rule, the
built-in-mode guard and the phone overlay), the frame sender (apply()) and
the text scroll timer. Reads/writes state via ``self`` (the concrete
:class:`YeelightCubeLight`); used only as a mixin.
"""
import asyncio
import logging
import math
import time

from yeelight import BulbException  # type: ignore

from .preview_listeners import existing_preview_listeners
from .color_utils import rgb_to_hex
from .color_adjustments import adjust_color
from .const import DEFAULT_SCROLL_STYLE, INTERNAL_REDRAW, SCROLL_INTERVAL_DEFAULT
from .const import LAMP_MODES, MODE_NATIVE_EFFECT, ROTATION_KIND_MODES
from .lamp_protocol import (
    trace_frame,
    CubeConnectionError,
    CubeFxModeLost,
    encode_rgb_frame,
    is_connection_error,
)
from .lamp_power import NO_LIMIT_W, estimated_power
from .light_color import hardware_brightness_for
from .stream_routes import LITE_LAN_GAP

_LOGGER = logging.getLogger(__name__)

# The waits around direct mode, in seconds, by the connection in use
# (LampClient.transport), read where each one happens:
# - native_exit_settle: leaving a built-in mode (clock, effect), before
#   activate_fx_mode, so the native renderer settles (light.ensure_fx_ready);
# - direct_mode_settle: after activate_fx_mode, before the first frame;
# - native_exit_resend: leaving a built-in mode, before the first frame is
#   sent once more (it can be dropped while the lamp switches; apply());
# - staleness: direct mode is activated again before a frame when none was
#   drawn for this long (an idle Cube could leave it silently, ignoring
#   update_leds without an error); None: never;
# - blank_repeat: leaving a drawing for a built-in mode, the black frame is
#   sent again this long after the first (None: once). Over UDP a frame is
#   not acknowledged: a dropped one would leave the drawing in the lamp,
#   shown again for a moment when the drawing comes back. Over TCP it
#   arrives (and a second one would wait ~1 s).
# UDP: at these waits a clock or an effect goes to a drawing without a
# flicker or a lost first frame, and a drawing is shown at once even after
# 150 s without a frame (a session the lamp dropped while idle is put in
# direct mode again when it opens: LampClient._udp_request). TCP: the waits
# that suit a TCP connection.
ACTIVATION_TIMING = {
    "udp": {"native_exit_settle": 0.0, "direct_mode_settle": 0.05, "native_exit_resend": 0.03,
            "staleness": None, "blank_repeat": 0.05},
    "tcp": {"native_exit_settle": 0.3, "direct_mode_settle": 0.15, "native_exit_resend": 0.12,
            "staleness": 90.0, "blank_repeat": None},
}
# The Text card's tiles while a text scrolls (_send_text_previews): at most
# this often (s), whatever the scroll speed; every mode's and font's frame is
# drawn each time.
TEXT_PREVIEW_INTERVAL = 0.15

# The text scroll's frames (_handle_scroll_step) go on one steady beat, one
# per step at the Text scroll: Interval, with nothing between them: the
# lamp's connection does not send the last frame again meanwhile
# (LampClient.scroll_paces_itself), which put a frame just before the next
# step's whenever a step came after its 0.25 s re-send (a slow frame, the
# pause at each end of a bounce, an Interval over 0.25 s): a new picture
# right after a repeat hangs a Cube Lite within minutes. A pause longer than
# this is cut into equal beats with the same picture again (a Cube Lite
# streamed at 1 frame a second runs for hours; a long silence mid-stream
# can hang it).
SCROLL_MAX_SILENCE = 1.0
# While the lamp cannot take frames (stuck, being brought back, not
# reached), the scroll asks again this often instead of sending its steps.
SCROLL_HOLD_RECHECK = 1.0
# A Cube Lite's scroll frames are never closer than LITE_LAN_GAP
# (stream_routes): with a shorter Interval each frame moves the text as many
# columns as that Interval would in the time, so it keeps its speed.
# The longest text shown (set_custom_text, the Display text control): a state
# is at most 255 characters, and the text control's state is the text.
MAX_TEXT_LENGTH = 255

# While a text scrolls, the frames drawn are given to the cameras and the power
# sensors at most this often, in seconds, and the last one always. The light's
# state is written with the scroll's first frame and when it stops, not at each
# step: every write is a row in Home Assistant's history (one a second was
# ~86,000 rows a day). Every step goes to the previews listening to the
# light's frames (yeelight_cube/stream_frames) and to the Text card's tiles.
SCROLL_PUBLISH_INTERVAL = 1.0

MUSIC_FLOW_EXIT_UPDATE_TYPES = {
    "turn_off",
    "brightness_change",
    "text_change",
    "color_change",
    "pixel_art",
}


class DisplayMixin:
    """The display queue, the frame sender and the text scroll timer."""

    def _init_display_state(self):
        """The frame sender's and the text scroll timer's state (scroll_text).
        Called by YeelightCubeLight.__init__."""
        # The frame with its color effects, before the lamp-only stages
        # (low-brightness correction, per-channel accuracy): snapshotted in
        # apply(), published as matrix_colors and re-sent by the brightness
        # fast path.
        self._base_matrix_colors = None
        
        # Power limit in W (NO_LIMIT_W = off): frames sent to the lamp are
        # dimmed so its estimated draw stays under it, for weak or shared
        # power supplies (lamp_power.py).
        self._power_limit = NO_LIMIT_W
        # Estimated draw of the last frame sent (None until one is sent).
        self._last_frame_power = None
        # When a drawn frame was last published (monotonic), the publication
        # waiting for SCROLL_PUBLISH_INTERVAL, and whether it tells the
        # cameras too (_publish_frame).
        self._frame_published_at = 0.0
        self._frame_publish_timer = None
        self._frame_publish_cameras = False

        # Text scrolling functionality
        # Seconds per step (the Text scroll: Interval; saved as scroll_speed).
        self._scroll_interval = SCROLL_INTERVAL_DEFAULT
        self._scroll_enabled = True  # Whether to enable auto-scroll for long text
        self._scroll_offset = 0  # Current scroll position
        # 1: the text moves left (its offset grows), -1: back right (Bounce).
        self._scroll_direction = 1
        # Back and forth, or a loop (const.SCROLL_STYLES).
        self._scroll_style = DEFAULT_SCROLL_STYLE
        self._scroll_timer = None  # Timer for auto-scrolling
        self._max_scroll_offset = 0  # Maximum scroll offset for current text
        # The first one (below 0 when the text comes back from the right
        # edge: a loop after its exit).
        self._min_scroll_offset = 0

    async def erase_all(self):
        background_color_hex = rgb_to_hex(self._background_color)
        for module in self._layout.device_layout:
            module.set_colors([background_color_hex])

    async def set_custom_text(self, text_chars: str):
        if not isinstance(text_chars, str):
            _LOGGER.error("set_custom_text received non-string character: %s", text_chars)
            return
        # Prevent empty text -- the lamp misbehaves when given
        # an empty string.  Use a single space instead (renders as blank).
        if text_chars == "":
            text_chars = " "
        self._custom_text = text_chars
        
        # Notify text input entity of the change (only if it's been added to hass)
        self._notify("text_input")
        
        # Push HA state eagerly so automations see the new custom_text
        # immediately (see handle_set_custom_text for detailed rationale).
        if self.hass is not None:
            self.async_schedule_update_ha_state()
        
        if self._is_on and not self._text_waits_for_matrix():
            await self.async_apply_display_mode(update_type='text_change')

    async def async_apply_display_mode(self, update_type: str = 'display_update', bypass_lock: bool = False):
        """Queue a display mode update to be processed sequentially"""
        if self._external_display and update_type in {
            "display_update", "display_retry",
        }:
            return
        # A lamp that is off is never drawn on (pixel data turns it on) unless
        # commands may turn it on (the "auto-turn-on" option): every action
        # keeps its new content, shown when the lamp is turned on.
        if not self._is_on and not self._should_auto_turn_on():
            _LOGGER.debug(
                "[AUTO-TURN-ON] [%s] '%s' kept for when the lamp is turned on",
                self._ip, update_type,
            )
            return
        if update_type in {"color_change", "pixel_art", "text_change"} and (
            self._rotation_resume_pending
            or (
                self._rotation_active
                and self._mode != (ROTATION_KIND_MODES.get(self._rotation_kind, MODE_NATIVE_EFFECT))
            )
        ):
            self.stop_effect_rotation()
        # Calibration lock: while the wizard owns the lamp, drop every display
        # update that doesn't explicitly bypass the lock (i.e. anything not coming
        # from the wizard). This freezes the panel on the wizard's test pattern so
        # automations (custom text, pixel art, clock, sensors...) can't disturb it.
        if self._calibration_lock and not bypass_lock:
            _LOGGER.debug(
                "[CALIB_LOCK] [%s] Display update '%s' ignored "
                "-- calibration lock active",
                self._ip, update_type
            )
            return

        if self._music_flow_enabled:
            if update_type not in MUSIC_FLOW_EXIT_UPDATE_TYPES:
                _LOGGER.debug(
                    "[MUSIC FLOW] [%s] Ignoring background display update '%s'",
                    self._ip,
                    update_type,
                )
                return
            await self.async_set_music_flow(False, restore_display=False)

        if self._native_mode_suppresses(update_type, bypass_lock):
            return
        # NOTE: _apply_cooldown removed. It was silently DROPPING updates
        # when they arrived within 100ms of each other (e.g., rapid pixel
        # drawing or fast slider changes). Redraws queued for the lamp are
        # coalesced instead (_execute_hardware_op, coalesce="display": only
        # the newest waiting one runs, and it draws the latest state).
        # Dropping here caused lost pixel art frames and missed state changes.
        is_retry = update_type == 'display_retry'
        
        if self._retry_limit_blocks(update_type, is_retry):
            return
        
        log_level = _LOGGER.info if is_retry else _LOGGER.debug
        log_level(f"[DISPLAY] async_apply_display_mode called - mode: '{self._mode}', text: '{self._custom_text}', type: '{update_type}', is_on: {self._is_on}")
        
        async def apply_requested_display():
            # External control can arrive while this operation waits for the
            # device lock. Recheck before a queued retry/remote restore draws.
            if self._external_display and (
                self._restoring_after_lamp
                or update_type in {"display_update", "display_retry"}
            ):
                return
            await self._apply_display_mode_internal()

        # Execute the display update under the global lock with error handling
        return await self._execute_hardware_op(
            apply_requested_display,
            f"display:{update_type}",
            coalesce="display",
        )

    def _native_mode_suppresses(self, update_type: str, bypass_lock: bool) -> bool:
        """async_apply_display_mode: whether ``update_type`` is dropped
        because the lamp shows a built-in mode of its own."""
        # LAMP-NATIVE MODE OWNERSHIP: while the lamp is physically showing a
        # built-in clock / native animation / color flow, suppress *incidental*
        # matrix re-renders that would clobber it -- e.g. a sensor/template-driven
        # set_custom_text (text_change), a periodic refresh (display_update), or a
        # stale retry (display_retry).  This is the common "one lamp shows a clock,
        # an automation keeps pushing text to it" conflict.
        #
        # DELIBERATE switches to matrix content (pixel_art, color_change from the
        # content-mode select, turn_on, brightness_change, and remote_restore: a
        # remote button's press putting the content back after the lamp or
        # another app showed its own) are NOT in this set, so
        # they pass through; when they render, apply() -> ensure_fx_ready()
        # clears _in_native_fw_mode, so subsequent updates flow normally again.
        #
        # Persisted Clock / Native Effect modes (_mode in those values) route to
        # their own activation path in _apply_display_mode_internal and must NOT
        # be suppressed, so they are excluded by the _mode check.
        _NATIVE_COMPETING_UPDATE_TYPES = {
            "text_change", "display_update", "display_retry", INTERNAL_REDRAW,
        }
        # A Cube Matrix's drawing over Matter is in a built-in mode too, but
        # shows Home Assistant's own picture: its text and scroll steps pass.
        if (
            self._in_native_fw_mode
            and not self._shows_own_drawing
            and not self._external_display
            and self._mode not in LAMP_MODES
            and update_type in _NATIVE_COMPETING_UPDATE_TYPES
            and not bypass_lock
        ):
            if self._display_overlay:
                # save_state ... restore_state: shown on purpose, once.
                self._display_overlay = False
            else:
                _LOGGER.debug(
                    "[DISPLAY] [%s] Update '%s' suppressed -- lamp is in a built-in "
                    "mode. Switch the content mode or apply a drawing to leave it.",
                    self._ip, update_type,
                )
                return True
        return False

    def _retry_limit_blocks(self, update_type: str, is_retry: bool) -> bool:
        """async_apply_display_mode: whether ``update_type`` is dropped
        because the retry limit was reached (a user action resets it)."""
        # Only reset the retry counter when it has actually HIT the limit
        # AND the update is a genuine user action (not a periodic display_update).
        #
        # User actions: turn_on, brightness_change, text_change, color_change,
        #               pixel_art (used by service calls)
        # Periodic:     display_update (from HA state polling, clock, sensors)
        #
        # Previously ANY non-retry call reset the counter.  This meant periodic
        # display_update calls arriving every ~30s would restart the retry
        # cycle for a device that's genuinely offline -- retrying forever.
        # Now only explicit user actions restart retries.
        user_action_types = {
            'turn_on', 'turn_off', 'brightness_change', 'text_change',
            'color_change', 'pixel_art', 'power_limit', 'remote_restore',
            INTERNAL_REDRAW,
        }
        is_user_action = update_type in user_action_types
        if not is_retry and self._display_retry_count >= self.MAX_DISPLAY_RETRIES:
            if is_user_action:
                _LOGGER.debug(
                    "[DISPLAY] [%s] User action '%s' reset retry counter "
                    "(%s -> 0) -- retries will resume",
                    self._ip, update_type, self._display_retry_count
                )
                self._display_retry_count = 0
                # Cancel any pending retry task -- without this, the old
                # retry fires immediately and pushes the counter back to the limit
                if self._retry_display_task and not self._retry_display_task.done():
                    self._retry_display_task.cancel()
                    _LOGGER.debug("[DISPLAY] [%s] Cancelled stale retry task", self._ip)
            else:
                _LOGGER.debug(
                    "[DISPLAY] [%s] Periodic '%s' skipped -- device offline, "
                    "retry limit reached (%s/%s). "
                    "A user action will restart retries.",
                    self._ip, update_type, self._display_retry_count,
                    self.MAX_DISPLAY_RETRIES
                )
                return True  # Don't queue -- device is offline and no user is actively requesting
        return False

    def _prepared_frame(self) -> list:
        """The layout's frame as it is sent, before the power limit: its
        color effects, then the brightness-dependent stages (low-brightness
        correction, per-channel accuracy), written back to the layout.

        The frame with its color effects but without those stages is kept as
        ``_base_matrix_colors``: the snapshot _apply_brightness_only starts
        from (so it must not apply the color effects again) and the colors
        the cards and the camera show. Used by apply and, for a Cube Matrix
        drawing over Matter, _apply_matrix_drawing (light_matrix)."""
        frame = self._layout_colors()
        effects = self._has_color_effects
        if effects:
            adjustments = self.color_adjustments()
            frame = [adjust_color(rgb, adjustments) for rgb in frame]
        self._base_matrix_colors = frame
        staged = self._brightness_stages(frame)
        if effects or staged is not frame:
            self._write_layout_colors(staged)
        return staged

    async def apply(self, *, off_frame: bool = False):
        """Draw the display. ``off_frame``: the black picture turn_off draws
        (the lamp stays powered): the light stays off."""
        drawn = False
        try:
            if claim := getattr(self, "_claim_display", None):
                claim()
            # Fast-fail: if we're in cooldown after a failed connection attempt,
            # RAISE so the queue processor sees this as a failure and schedules
            # a retry. Previously this returned silently, which the queue processor
            # treated as success -- cancelling the retry chain and leaving the lamp
            # dark forever.
            if not self._lamp_client.is_connected():
                _LOGGER.log(
                    self._lamp_client.outage_log_level(),
                    "[APPLY] [%s] SKIP -- cooldown active, raising to trigger retry "
                    "(fx_direct=%s, is_on=%s, "
                    "retry_count=%s/%s) "
                    "[%s]",
                    self._ip, self._fx_mode_is_direct, self._is_on,
                    self._display_retry_count, self.MAX_DISPLAY_RETRIES,
                    self._lamp_client.summary
                )
                raise CubeConnectionError("Cooldown active -- device not yet reachable")
            
            # Direct mode is activated again below when it can no longer be
            # trusted (a reconnection, or idle too long).
            # Even an all-black frame used for logical "off" powers the lamp.
            if note_power := getattr(self, "_expect_lamp_power", None):
                note_power(True)
            self._direct_mode_trusted()

            # Ensure lamp is in direct FX mode before sending pixel data
            # (ensure_fx_ready: in the UDP session, else on a fresh TCP
            # connection -- the Cube sometimes ignores activate_fx_mode on a
            # reused persistent TCP socket).
            hardware_brightness = hardware_brightness_for(self._brightness)
            # Capture whether this apply is LEAVING a built-in renderer
            # (clock / native animation / color flow) BEFORE ensure_fx_ready()
            # clears the flag.  The lamp needs time to tear down the native
            # renderer after activate_fx_mode, and the FIRST update_leds can be
            # silently dropped during that window (accepted at TCP level, zero
            # visual effect) -- which is why a single send left the panel stuck
            # and a manual second send fixed it.  We re-send one frame below to
            # make the switch deterministic.
            # The picture (a still one, or a scroll step) as the lamp's drawing
            # over Matter when it can: the stream's route (light_matrix).
            draws = getattr(self, "draws_over_matter", None)
            if draws is not None and draws():
                if await self._apply_matrix_drawing(off_frame):
                    drawn = True  # published below (_publish_frame)
                    return
            leaving_native_fw_mode = self._in_native_fw_mode and not self._fx_mode_is_direct
            if not self._fx_mode_is_direct:
                await self.ensure_fx_ready()
            # The lamp's hardware brightness, before any frame of this update
            # and only when it differs (or is unknown): in direct mode a
            # set_bright after frames can make the lamp show an older picture
            # again (lamp_client_udp.FRAME_SETTLE_DELAY). Over TCP it goes on the
            # persistent socket, with the frames.
            await self._apply_hardware_brightness(hardware_brightness)

            frame = self._prepared_frame()
            lamp_frame = self._lamp_frame(frame)
            raw_rgb_data = encode_rgb_frame(lamp_frame)

            _apply_t0 = time.time()

            self._log_frame_send(frame, lamp_frame, hardware_brightness)

            _t_before_send, _t_after_send = await self._send_frame(
                raw_rgb_data, leaving_native_fw_mode
            )

            # IMPORTANT: When we send pixel data, the lamp automatically turns on
            # So we must update our internal state to match the hardware state
            # (not for turn_off's black picture: marking the light on there
            # made cards see it on and send turn_off again on every click).
            if not self._is_on and not off_frame:
                _LOGGER.debug("[APPLY] Lamp auto-turned on by pixel data, updating state")
                self._is_on = True
            
            # The cameras are told of the new frame with the state written
            # below (_publish_frame).
            drawn = True
            _LOGGER.debug(
                "[TIMING] [%s] apply pipeline: send=%.1fms total=%.1fms",
                self._ip, (_t_after_send - _t_before_send)*1000,
                (time.time() - _apply_t0)*1000,
            )

        except BulbException as e:
            self._apply_bulb_failed(e)
            raise
            
        except Exception as e:
            self._apply_failed(e)
            raise
        finally:
            if self.hass is not None:
                self._publish_frame(cameras=drawn)

    async def _apply_hardware_brightness(self, hardware_brightness) -> None:
        """apply()'s brightness step: set_bright, only when the hardware
        brightness differs from the last one sent (or is unknown)."""
        if hardware_brightness != self._last_hardware_brightness:
            _LOGGER.debug(
                "[BRIGHTNESS_DIAG] [%s] APPLY -- sending set_bright: "
                "user=%s/255, hardware=%s%%, prev_hw=%s, mode='%s'",
                self._ip, self._brightness, hardware_brightness,
                self._last_hardware_brightness, self._mode
            )
            try:
                await self._lamp_client.send_command_fast("set_bright", [hardware_brightness])
                self._note_hardware_brightness(hardware_brightness)
            except Exception as e:
                if is_connection_error(e):
                    raise
                _LOGGER.debug(
                    "[BRIGHTNESS_DIAG] [%s] APPLY -- set_bright FAILED: %s", self._ip, e
                )
        else:
            _LOGGER.debug(
                "[BRIGHTNESS_DIAG] [%s] APPLY -- set_bright SKIPPED "
                "(unchanged at %s%%)",
                self._ip, hardware_brightness
            )

    def _log_frame_send(self, frame, lamp_frame, hardware_brightness) -> None:
        """apply()'s debug line for the frame about to be sent."""
        # The lit pixels, for the debug log only.
        lit = (
            sum(1 for rgb in frame if tuple(rgb) != (0, 0, 0))
            if _LOGGER.isEnabledFor(logging.DEBUG) else 0
        )
        idle_since_last_cmd = time.time() - self._lamp_client.last_command_time if self._lamp_client.last_command_time > 0 else -1
        
        _LOGGER.debug(
            "[APPLY] [%s] Sending update_leds: "
            "%s lit / %s dark pixels, power=%.1fW%s "
            "text='%s' mode='%s' "
            "idle=%.1fs fx_age=%.0fs "
            "bright=%s/255 hw=%s%%",
            self._ip, lit, len(frame) - lit,
            # estimated draw of the frame sent (see lamp_power.py)
            self._last_frame_power,
            "" if lamp_frame is frame else
            f" (limited from {estimated_power(frame, hardware_brightness or 100):.1f}W)",
            (self._custom_text or '')[:10], self._mode,
            idle_since_last_cmd, time.time() - self._last_fx_mode_time,
            self._brightness, hardware_brightness
        )

    async def _send_frame(self, raw_rgb_data: str, leaving_native_fw_mode: bool) -> tuple:
        """apply()'s send step: the frame, then once more when the lamp
        just left a built-in mode. Returns when the first send started
        and ended (time.time())."""
        _t_before_send = time.time()
        trace_frame(self._ip, "frame", raw_rgb_data)
        await self._draw_direct(raw_rgb_data)
        _t_after_send = time.time()
        # Refresh the FX mode timestamp on every successful draw.  Without
        # this the staleness clock keeps running from the last
        # activate_fx_mode call, so any periodic trigger (e.g. a 60 s
        # sensor update) exceeds the threshold and forces an unnecessary
        # full re-activation which briefly shows the default Yeelight ribbon
        # before the pixel data arrives.
        self._last_fx_mode_time = _t_after_send
        _LOGGER.debug(
            "[TIMING] [%s] draw_matrices_fast: %.1fms", self._ip, (_t_after_send - _t_before_send)*1000)

        # NATIVE-EXIT RE-SEND: When leaving a built-in renderer, the
        # first update_leds above can be dropped while the lamp finishes
        # switching into direct mode.  The lamp is now in direct mode
        # (_draw_direct made sure of it), so re-send the same frame once --
        # this is the deterministic equivalent of the manual second send
        # that was previously needed.
        if leaving_native_fw_mode:
            await asyncio.sleep(ACTIVATION_TIMING[self._lamp_client.transport]["native_exit_resend"])
            _LOGGER.debug(
                "[APPLY] [%s] Native-exit re-send of first frame "
                "(lamp just left clock/native mode)",
                self._ip
            )
            trace_frame(self._ip, "native-exit re-send: frame", raw_rgb_data)
            await self._draw_direct(raw_rgb_data)
            self._last_fx_mode_time = time.time()
        return _t_before_send, _t_after_send

    def _apply_bulb_failed(self, e) -> None:
        """apply()'s record and log of a BulbException (re-raised by apply)."""
        error_dict = e.args[0] if e.args and isinstance(e.args[0], dict) else {}
        error_code = error_dict.get('code', 0)
        error_message = error_dict.get('message', str(e))
        
        self._last_connection_error = f"BulbException: {error_message}"
        connection_lost = isinstance(e, CubeConnectionError)
        if connection_lost:
            self._direct_mode_lost()
        if connection_lost:
            _LOGGER.debug(
                "[APPLY] [%s] BulbException (connection): code=%s, "
                "msg='%s' -- re-raising for retry",
                self._ip, error_code, error_message
            )
        else:
            _LOGGER.warning(
                "[APPLY] [%s] BulbException: code=%s, "
                "msg='%s' -- re-raising for retry",
                self._ip, error_code, error_message
            )

    def _apply_failed(self, e) -> None:
        """apply()'s record and log of any other error (re-raised by apply)."""
        msg = str(e)
        self._last_connection_error = msg
        connection_lost = is_connection_error(e)
        if connection_lost:
            self._direct_mode_lost()
        if connection_lost:
            _LOGGER.debug(
                "[APPLY] [%s] Connection issue: %s: %s -- re-raising for retry", self._ip, type(e).__name__, msg
            )
        else:
            _LOGGER.error("[APPLY] [%s] Unexpected error: %s: %s", self._ip, type(e).__name__, e)

    def _publish_frame(self, *, cameras: bool = True) -> None:
        """Publish what apply() drew: the light's state (its matrix_colors,
        and the power sensors with it) and, ``cameras``, the new frame to
        the cameras. While a text scrolls, at most once per
        SCROLL_PUBLISH_INTERVAL: a step in between is published with the
        next one, or when the interval ends (so the last frame always is);
        each step goes to the previews listening to the light's frames.
        The light's state is written with the scroll's first frame only
        (_publish_frame_now)."""
        self._frame_publish_cameras = self._frame_publish_cameras or cameras
        if self._is_scrolling:
            if cameras:
                self._send_frame_to_previews()
                self._send_text_previews()
            wait = self._frame_published_at + SCROLL_PUBLISH_INTERVAL - time.monotonic()
            if wait > 0:
                if self._frame_publish_timer is None:
                    self._frame_publish_timer = self.hass.loop.call_later(
                        wait, self._publish_frame_now
                    )
                return
        self._publish_frame_now()

    def _publish_frame_now(self) -> None:
        """Publish the frame now (_publish_frame). A scroll step after the
        scroll's first frame: the cameras and the power sensors get it
        without a write of the light's state (no history row per step);
        the scroll's stop writes it again (light_state._set_scrolling)."""
        if self._frame_publish_timer is not None:
            self._frame_publish_timer.cancel()
            self._frame_publish_timer = None
        if self.hass is None:
            return
        self._frame_published_at = time.monotonic()
        cameras, self._frame_publish_cameras = self._frame_publish_cameras, False
        if self._is_scrolling and self._scroll_frame_written:
            if cameras:
                self._notify_camera_preview(write_state=False)
            self._update_power()
            return
        self._scroll_frame_written = self._is_scrolling
        if cameras:
            self._notify_camera_preview()
        self.async_schedule_update_ha_state()

    def _send_frame_to_previews(self) -> None:
        """A scroll step's frame (as matrix_colors gives it) to the previews
        listening to the light's frames (light_studio.
        add_stream_preview_listener: yeelight_cube/stream_frames)."""
        listeners = existing_preview_listeners(self, "stream")
        if listeners is None:
            return
        frame = self._published_matrix_colors()
        if frame:
            listeners.notify(frame)

    def _send_text_previews(self) -> None:
        """A scroll step's Text card tiles (text_previews_payload) to the
        cards listening (add_text_preview_listener: yeelight_cube/
        text_previews): drawn only while one listens, at most once per
        TEXT_PREVIEW_INTERVAL (a step in between is drawn when it ends, so
        the last position always is)."""
        if existing_preview_listeners(self, "text") is None:
            return
        wait = getattr(self, "_text_previews_at", 0.0) + TEXT_PREVIEW_INTERVAL - time.monotonic()
        if wait > 0 and self.hass is not None:
            if getattr(self, "_text_previews_timer", None) is None:
                self._text_previews_timer = self.hass.loop.call_later(wait, self._send_text_previews_now)
            return
        self._send_text_previews_now()

    def _send_text_previews_now(self) -> None:
        """The Text card tiles now, to every card listening (_send_text_previews)."""
        timer = getattr(self, "_text_previews_timer", None)
        if timer is not None:
            timer.cancel()
            self._text_previews_timer = None
        listeners = existing_preview_listeners(self, "text")
        if listeners is None:
            return
        self._text_previews_at = time.monotonic()
        try:
            payload = self.text_previews_for_listeners()
        except Exception:  # noqa: BLE001 -- a preview never stops the scroll
            _LOGGER.debug("[SCROLL] [%s] The text previews failed", self._ip, exc_info=True)
            return
        listeners.notify(payload)

    def _direct_mode_trusted(self) -> bool:
        """Whether the lamp can still be trusted to be in direct mode; when
        not, _fx_mode_is_direct is cleared so it is activated again: the
        connection changed (TCP took over, a new TCP socket) or it was idle
        longer than its connection's staleness (ACTIVATION_TIMING; an idle Cube can leave direct
        mode silently)."""
        if self._lamp_client.consume_reconnected_flag():
            _LOGGER.info(
                "[APPLY] [%s] Reconnection detected -- activating direct mode again "
                "(fx_direct was %s)", self._ip, self._fx_mode_is_direct,
            )
            self._direct_mode_lost()
        elif self._fx_mode_is_direct and self._last_fx_mode_time > 0:
            fx_age = time.time() - self._last_fx_mode_time
            staleness = ACTIVATION_TIMING[self._lamp_client.transport]["staleness"]
            if staleness is not None and fx_age > staleness:
                _LOGGER.debug(
                    "[APPLY] [%s] Direct mode stale -- fx_age=%.0fs > %.0fs: activating it again",
                    self._ip, fx_age, staleness,
                )
                self._direct_mode_lost()
        return self._fx_mode_is_direct

    async def _draw_direct(self, raw_rgb_data: str) -> None:
        """Draw a frame in direct mode. When the connection changed under it
        (TCP took over from UDP, or a new TCP socket), the frame went where
        direct mode is not on: it is activated there and the frame drawn
        again, at once -- without a retry, and without sending the
        brightness again (unchanged; a set_bright after frames can bring an
        older picture back). Raises CubeFxModeLost if it changes again."""
        await self._lamp_client.draw_matrices_fast(raw_rgb_data)
        if not self._lamp_client.consume_reconnected_flag():
            return
        _LOGGER.debug(
            "[APPLY] [%s] Connection changed during update_leds -- "
            "direct mode again, frame again", self._ip,
        )
        await self.ensure_fx_ready()
        await self._lamp_client.draw_matrices_fast(raw_rgb_data)
        if self._lamp_client.consume_reconnected_flag():
            self._direct_mode_lost()
            raise CubeFxModeLost("Connection changed again during update_leds -- FX re-activation needed")

    # Text scrolling functionality
    def start_scroll_timer(self, delay=None):
        """Start the text scroll's beat: its next step ``delay`` from now
        (the Text scroll: Interval by default)."""
        if self._scroll_timer is not None:
            self._scroll_timer.cancel()
        
        if self._max_scroll_offset <= 0:
            self._scroll_timer = None
            self._scroll_streams(False)
            return
        # Scrolling streams frames, on its own steady beat
        # (_schedule_scroll_step): the lamp is checked meanwhile and its
        # connection sends no frame again of its own (LampClient.stream_running,
        # scroll_paces_itself).
        self._scroll_streams(True)
        self._scroll_due = self.hass.loop.time()
        self._schedule_scroll_step(delay if delay is not None else self._scroll_interval)

    def _scroll_streams(self, running: bool) -> None:
        """The scroll's frames start or stop (LampClient.stream_running and
        scroll_paces_itself)."""
        if (lamp_client := self._lamp_client) is None:
            return
        lamp_client.stream_running("scroll", running)
        lamp_client.scroll_paces_itself = running

    def _scroll_columns_per_frame(self) -> int:
        """How many columns the text moves a frame: one, or on a Cube Lite
        with an Interval shorter than LITE_LAN_GAP, as many as fit
        in that gap (the text keeps its speed, the lamp gets no frame
        closer than the gap). A Cube Matrix draws over Matter: one."""
        interval = self._scroll_interval
        if getattr(self, "is_cube_matrix", False) or interval <= 0 or interval >= LITE_LAN_GAP:
            return 1
        return math.ceil(LITE_LAN_GAP / interval - 1e-9)

    def _schedule_scroll_step(self, delay: float) -> None:
        """The next step ``delay`` after the last one was due, whatever the
        time its frame took (one steady beat), never closer than
        LITE_LAN_GAP on a Cube Lite. A pause longer than
        SCROLL_MAX_SILENCE (a slow Interval, the pause at each end of a
        bounce) is cut into equal beats where the same picture goes again
        (_scroll_repeats_left)."""
        if not getattr(self, "is_cube_matrix", False):
            delay = max(delay, LITE_LAN_GAP)
        beats = max(1, math.ceil(delay / SCROLL_MAX_SILENCE - 1e-9))
        self._scroll_beat = delay / beats
        self._scroll_repeats_left = beats - 1
        self._next_scroll_beat()

    def _next_scroll_beat(self) -> None:
        """The scroll timer at the next beat (_scroll_beat after the last
        one was due; now when that has passed: no burst to catch up)."""
        loop = self.hass.loop
        now = loop.time()
        due = max(getattr(self, "_scroll_due", now) + self._scroll_beat, now)
        self._scroll_due = due
        self._scroll_timer = loop.call_later(due - now, self._handle_scroll_step)
        _LOGGER.debug("[SCROLL] Next beat in %.3fs", due - now)

    def _scroll_held(self) -> bool:
        """Whether the lamp cannot take the scroll's frames now: it is
        being brought back over the LAN (light_link_recovery), it left the
        stream's checks unanswered (stream_silent: direct mode again for
        the next frame), or it is not reached (the connection's cooldown).
        The steps wait meanwhile instead of each being refused."""
        client = self._lamp_client
        if getattr(client, "stream_silent", False):
            self._direct_mode_lost()
            return True
        return bool(getattr(self, "_link_recovery_running", False)) or not client.is_connected()

    def _queue_scroll_frame(self) -> None:
        """Draw the scroll's frame (fire-and-forget: the queue coalesces a
        step still waiting, the beat never waits for the lamp). The redraw
        knows it is the beat's (light_render._show_text keeps the beat)."""
        self._scroll_frame_due = True
        self._create_tracked_task(
            self.async_apply_display_mode(),
            name=f"yeelight_cube_scroll_step_{self._ip}"
        )

    def _handle_scroll_step(self):
        """One beat of the scroll: the next step, or the same picture again
        within a long pause; none while the lamp cannot take frames."""
        if self._max_scroll_offset <= 0:
            self._scroll_timer = None
            self._scroll_streams(False)
            return
        loop = self.hass.loop
        if self._scroll_held():
            # Asked again a little later; the text goes on from where it
            # was once the lamp takes frames again.
            self._scroll_due = loop.time()
            self._scroll_timer = loop.call_later(SCROLL_HOLD_RECHECK, self._handle_scroll_step)
            return
        if getattr(self, "_scroll_repeats_left", 0) > 0:
            # Within a pause longer than SCROLL_MAX_SILENCE: the same
            # picture again, on the beat.
            self._scroll_repeats_left -= 1
            self._queue_scroll_frame()
            self._next_scroll_beat()
            return
            
        looping = self._scrolls_one_way()
        moved = 0
        for _ in range(self._scroll_columns_per_frame()):
            moved += 1
            self._scroll_one_column(looping)
            if not looping and self._scroll_offset in (0, self._max_scroll_offset):
                break  # an end of the bounce: its pause starts here
        
        _LOGGER.debug("[SCROLL] Scroll step: offset=%s, direction=%s, max=%s", self._scroll_offset, self._scroll_direction, self._max_scroll_offset)
        self._queue_scroll_frame()
        
        # Determine timer delay - first and last positions pause longer
        # when bouncing (a loop runs on evenly).
        if not looping and self._scroll_offset in (0, self._max_scroll_offset):
            # First or last position: pause for twice the scroll speed
            delay = self._scroll_interval * 2
            _LOGGER.debug("[SCROLL] Pausing at boundary position for %ss", delay)
        else:
            # Normal position: the scroll speed for each column moved
            delay = self._scroll_interval * moved
        
        self._schedule_scroll_step(delay)

    def _scroll_one_column(self, looping: bool) -> None:
        """The text one column further (_handle_scroll_step)."""
        if looping:
            # Always right to left: after the last position, the first
            # (where the copy after the gap began, or the text's first
            # column on the right edge once it has left).
            self._scroll_direction = 1
            self._scroll_offset += 1
            if self._scroll_offset > self._max_scroll_offset:
                self._scroll_offset = getattr(self, "_min_scroll_offset", 0)
        else:
            self._scroll_offset += self._scroll_direction
            # Check for direction change at boundaries
            if self._scroll_offset >= self._max_scroll_offset:
                self._scroll_offset = self._max_scroll_offset
                self._scroll_direction = -1  # Start scrolling back
            elif self._scroll_offset <= 0:
                self._scroll_offset = 0
                self._scroll_direction = 1  # Start scrolling forward

    def stop_scroll_timer(self):
        """Stop the auto-scroll timer"""
        if self._scroll_timer is not None:
            self._scroll_timer.cancel()
            self._scroll_timer = None
        # (As _scroll_streams: other parts of the light stop the scroll on
        # their own.)
        if (lamp_client := self._lamp_client) is not None:
            lamp_client.stream_running("scroll", False)
            lamp_client.scroll_paces_itself = False
        _LOGGER.debug("[SCROLL] Timer stopped")
