"""What the user is told, and what is kept, when a setting, an action or a
start cannot be done, in Home Assistant on a simulated lamp."""
import asyncio
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import pytest
from aiohttp.web import UrlDispatcher
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

import custom_components.yeelight_cube as integration
from conftest import set_up, settle, until
from custom_components.yeelight_cube import link_recovery, storage
from custom_components.yeelight_cube.const import CONF_DEVICE_ID, CONF_IP, CONF_MODEL, DOMAIN
from custom_components.yeelight_cube.effect_catalog import MUSIC_FLOW_EFFECTS

BLOCK = "custom_components.yeelight_cube"


# ── settings ────────────────────────────────────────────────────────────

async def test_an_unknown_setting_changes_nothing(lamp):
    light = lamp.light
    before = (light.font, light.orientation, light.alignment, light.device_orientation)
    lamp.clear()
    await light.set_font("none")
    await light.set_orientation("sideways")
    await light.set_alignment("middle")
    await light.set_device_orientation("inside out")
    assert (light.font, light.orientation, light.alignment, light.device_orientation) == before
    for change in (light.async_set_scroll_style, light.async_set_animation_layout,
                   light.async_set_power_on_state, light.async_set_music_flow_effect):
        with pytest.raises(ValueError):
            await change("none")
    for effects in ([], ["Rainbow"] * 9, ["No such effect"]):
        with pytest.raises(ValueError):
            await light.async_set_button_effects(effects)
    assert not lamp.received


async def test_a_setting_already_so_sends_nothing(lamp):
    light = lamp.light
    lamp.clear()
    await light.async_set_scroll_style(light._scroll_style)
    await light.async_set_animation_layout(light._animation_layout)
    assert not lamp.received


async def test_the_picture_published_turns_with_the_orientation(hass, lamp, act):
    await act("set_custom_text", text="L")
    light = lamp.light
    drawn = list(light._base_matrix_colors)
    await light.set_orientation("flipped")
    await settle(hass, lamp)
    assert light.orientation == "flipped" and light.device_orientation == "left"
    assert light._base_matrix_colors != drawn
    # A frame of another size is only reversed.
    light._base_matrix_colors = [(1, 0, 0), (2, 0, 0)]
    light._turn_published_picture("normal")
    assert light._base_matrix_colors == [(2, 0, 0), (1, 0, 0)]
    light._base_matrix_colors = None
    light._turn_published_picture("normal")


# ── music ───────────────────────────────────────────────────────────────

async def test_music_the_lamp_does_not_take_is_an_error(lamp, act, state):
    light = lamp.light
    effect = light._music_flow_effect
    lamp.refuse["set_ps"] = {"code": -1, "message": "no"}
    with pytest.raises(HomeAssistantError):
        await light.async_set_music_flow(True)
    assert light._music_flow_enabled is False
    lamp.refuse.clear()
    await light.async_set_music_flow(True)
    assert light._music_flow_enabled is True
    other = next(name for name in MUSIC_FLOW_EFFECTS if name != effect)
    with patch.object(light, "async_set_music_flow", AsyncMock(side_effect=HomeAssistantError("gone"))), \
            pytest.raises(HomeAssistantError):
        await light.async_set_music_flow_effect(other)
    assert light._music_flow_effect == effect
    await light.async_set_music_flow_effect(other)
    assert light._music_flow_effect == other
    # Force Refresh starts it again, and it is back after an outage.
    lamp.clear()
    await light.async_force_refresh()
    assert "set_ps" in lamp.methods()
    with patch.object(light, "async_set_music_flow", AsyncMock(side_effect=HomeAssistantError("gone"))):
        await light._async_lamp_back(None)
        await light._async_lamp_back(None)
    assert light._music_recovery_failed
    await light._async_lamp_back(None)
    assert not light._music_recovery_failed


async def test_music_goes_on_after_a_reload(hass, lamp, act):
    await lamp.light.async_set_music_flow(True)
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    lamp.light = lamp.entry.runtime_data.light
    await settle(hass, lamp)
    assert lamp.light._music_flow_enabled is True
    with patch(f"{BLOCK}.light_music_flow.async_save_data", AsyncMock(side_effect=OSError("disk full"))):
        await lamp.light.async_set_music_flow(False)
    assert lamp.light._music_flow_enabled is False


async def test_what_was_stored_of_the_music_is_checked(hass, lamp):
    light = lamp.light
    states = hass.data[DOMAIN]
    for stored in ("broken", {light._music_flow_runtime_storage_key(): "broken"},
                   {light._music_flow_runtime_storage_key(): {"music_flow_enabled": False}}):
        with patch.dict(states, {"device_runtime_state": stored}):
            light._restore_music_flow_runtime_state()
        assert light._music_flow_enabled is False


# ── the calibration lock ────────────────────────────────────────────────

async def test_a_calibration_left_open_releases_the_lamp(hass, lamp, act):
    light = lamp.light
    await act("set_calibration_lock", enabled=True)
    lamp.clear()
    await light.set_brightness(10)
    await light.async_turn_on(brightness=10)
    await light.async_turn_off()
    assert light.is_on and not lamp.received
    light._calibration_lock_unsub.cancel()  # its timer, run now
    light._auto_release_calibration_lock()
    assert light._calibration_lock is False
    light._auto_release_calibration_lock()


# ── rotation ────────────────────────────────────────────────────────────

async def test_a_rotation_step_that_cannot_be_shown(hass, lamp):
    light = lamp.light
    for item in ({"name": "No such effect"}, {"name": "Flowing Fire"}):
        light._rotation_kind = "native"
        assert await light._apply_rotation_native(item) is True
    light._rotation_kind = "clock"
    for name in ("No such style", "custom:gone"):
        assert await light._apply_rotation_clock({"name": name}) is True
    light._calibration_lock = True
    assert await light._apply_rotation_clock({"name": "White"}) is False
    light._calibration_lock = False
    assert await light._apply_rotation_clock({"name": "White", "color_mode": "custom", "color": [1, 2, 3]})
    hass.data[DOMAIN]["clock_presets"] = [{"id": "p", "name": "Mine", "color": [9, 8, 7]}]
    for mode, color in (("custom", [1, 2, 3]), ("normal", None), ("rainbow", None)):
        assert await light._apply_rotation_clock({"name": "custom:p", "color_mode": mode, "color": color})
    light._is_on = False
    assert await light._apply_rotation_item({"name": "White"}) is False


@pytest.mark.parametrize("problem", ["off", "gone"])
async def test_a_saved_rotation_is_resumed_only_when_it_can(lamp, problem):
    light = lamp.light
    light._rotation_restore = {"kind": "native", "items": [{"name": "Rainbow"}], "group": ["a", "b"], "interval": 60}
    if problem == "off":
        await light._async_resume_saved_rotation()  # the lamp shows a text
        assert not light._rotation_active
    else:
        light._mode = "Native Effect"
        with patch.object(light, "start_effect_rotation", AsyncMock(side_effect=HomeAssistantError("gone"))) as start:
            await light._async_resume_saved_rotation()
        assert start.await_args.kwargs["group"] == ["a", "b"]
    assert light._rotation_restore is None
    await light._async_resume_saved_rotation()


# ── drawing ─────────────────────────────────────────────────────────────

async def test_a_drawing_with_unreadable_pixels_draws_the_others(lamp):
    light = lamp.light
    light._custom_draw_active = True
    light._custom_pixels = [
        "nothing", {"position": -1, "color": [1, 1, 1]}, {"position": 500, "color": [1, 1, 1]},
        {"position": 0, "color": "red"}, {"position": 1, "color": [None, 0, 0]}, {"position": 2, "color": [0, 0, 255]},
    ]
    lamp.clear()
    await light.async_apply_display_mode(update_type="pixel_art")
    await until(lambda: lamp.frames())
    assert sum(1 for color in lamp.frames()[-1] if color != (0, 0, 0)) == 1


async def test_a_lamp_that_is_offline_is_asked_again_only_by_the_user(hass, lamp):
    light = lamp.light
    light._display_retry_count = light.MAX_DISPLAY_RETRIES
    lamp.clear()
    await light.async_apply_display_mode(update_type="display_update")
    assert not lamp.frames()
    light._retry_display_task = asyncio.get_running_loop().create_task(asyncio.sleep(30))
    await light.async_apply_display_mode(update_type="text_change")
    await until(lambda: lamp.frames())
    assert light._display_retry_count == 0
    light._mode = "No such mode"
    await light.async_apply_display_mode(update_type="text_change")
    assert light._mode == "Solid Color"


async def test_the_clock_follows_the_time_zone(lamp, act):
    await act("set_clock_style", style="White")
    light = lamp.light
    light._native_clock_timezone_offset = 99
    lamp.clear()
    await light.async_update()
    assert lamp.sent("set_fx_effect")


# ── the debug actions ───────────────────────────────────────────────────

async def test_a_debug_action_that_fails_answers_the_error(lamp, act):
    client = lamp.light.lamp_client
    gone = AsyncMock(side_effect=OSError("gone"))
    with patch.object(client, "query_raw_command", gone):
        answer = await act("query_raw", response=True, method="get_prop", params=["power"])
        assert (answer["ok"], answer["error"]) == (False, "gone")
    with patch.object(client, "send_raw_command", gone):
        assert (await act("set_default", response=True))["ok"] is False
    with patch.object(client.device, "get_capabilities", Mock(side_effect=OSError("gone"))):
        assert (await act("get_capabilities", response=True))["ok"] is False
    with patch.object(client.device, "get_capabilities", Mock(return_value=None)):
        assert (await act("get_capabilities", response=True))["capabilities"] == {}
    # What would crash the lamp is refused before it is sent.
    lamp.clear()
    answer = await act("query_raw", response=True, method="set_fx_effect", params=[59, 0, 4, {"mode": 59, "color": [1, 2, 3, 4, 5]}])
    assert answer["ok"] is False and not lamp.received
    for args in (["x"], [1]):
        await act("bulb_call", response=True, member="set_power_mode", args=args)
    await act("bulb_call", response=True, member="set_rgb", args=[1, 2, 3], kwargs={"light_type": "x"})


# ── the lamp's data and its set-up ──────────────────────────────────────

async def test_the_store_is_only_written_once_it_was_read(hass, caplog):
    await storage.async_save_data(hass)
    hass.data[DOMAIN] = {}
    await storage.async_save_data(hass)
    assert "cannot save" in caplog.text and "No storage object" in caplog.text


async def test_a_store_that_cannot_be_read_fails_the_set_up(hass, simulated):
    lamp = await simulated()
    broken = SimpleNamespace(async_load=AsyncMock(side_effect=OSError("disk")), async_save=AsyncMock())
    with patch(f"{BLOCK}.storage.Store", lambda *args, **kwargs: broken), pytest.raises(AssertionError):
        await set_up(hass, lamp)
    assert hass.data[DOMAIN]["storage_init_error"] == "disk"


async def test_the_cards_are_served_another_way_when_theirs_fails(hass, simulated, hass_client):
    add_get = UrlDispatcher.add_get

    def refused(router, path, *args, **kwargs):
        if path.startswith("/yeelight_cube/"):
            raise RuntimeError("changed")
        return add_get(router, path, *args, **kwargs)

    with patch.object(UrlDispatcher, "add_get", refused):
        await set_up(hass, await simulated())
    answer = await (await hass_client()).get("/yeelight_cube/yeelight-cube-lamp-preview-card.js")
    assert answer.status == 200 and "no-cache" not in answer.headers.get("Cache-Control", "")


async def test_cards_that_cannot_be_added_are_told(hass, simulated, caplog):
    broken = SimpleNamespace(async_create_item=None, async_items=Mock(side_effect=RuntimeError("changed")))
    hass.data["lovelace"] = SimpleNamespace(resources=broken)
    with patch("homeassistant.components.frontend.add_extra_js_url", side_effect=RuntimeError("changed")):
        await set_up(hass, await simulated())
    assert "Could not register Lovelace resources" in caplog.text
    assert "Could not load the Lovelace cards" in caplog.text


async def test_a_scan_that_fails_is_only_logged(hass, lamp, caplog):
    with patch("yeelight.discover_bulbs", side_effect=OSError("no network")):
        await integration._async_ssdp_discover_cubes(hass)
        with patch(f"{BLOCK}.rediscovery.scan_due", return_value=10):
            assert await integration._async_try_rediscover(hass, lamp.entry, lamp.ip) is None
        with patch(f"{BLOCK}.rediscovery.scan_due", return_value=None):
            assert await integration._async_try_rediscover(hass, lamp.entry, lamp.ip) is None
    assert "[SSDP-SCAN] Scan failed: no network" in caplog.text
    assert "[REDISCOVER] Scan failed: no network" in caplog.text


async def test_a_lamp_found_again_drops_its_own_offer(hass, lamp):
    flows = [
        {"flow_id": "1", "context": {"unique_id": "1234abcd"}}, {"flow_id": "2", "context": {"unique_id": lamp.ip}},
        {"flow_id": "3", "context": {"unique_id": "9999"}},
    ]
    abort = Mock(side_effect=[None, HomeAssistantError("gone")])
    manager = hass.config_entries.flow
    with patch.object(manager, "async_progress_by_handler", lambda *args: flows), \
            patch.object(manager, "async_abort", abort):
        integration._async_dismiss_own_discovery_flows(hass, "0x000000001234abcd", lamp.ip)
    assert [call.args[0] for call in abort.call_args_list] == ["1", "2"]


async def test_an_early_entity_keeps_its_id_when_todays_is_taken(hass, simulated):
    lamp = await simulated()
    lamp.entry = MockConfigEntry(
        domain=DOMAIN, unique_id="1234abcd", title="Yeelight Cube (127.0.0.7)",
        data={CONF_IP: lamp.ip, CONF_DEVICE_ID: "1234abcd", CONF_MODEL: "CubeLite"},
    )
    lamp.entry.add_to_hass(hass)
    registry = er.async_get(hass)
    platform, suffix = integration._ENTITY_SUFFIXES_BY_PLATFORM[0]
    for base in ("127_0_0_1", lamp.entry.entry_id):
        registry.async_get_or_create(platform, DOMAIN, f"yeelight_cube_{base}{suffix}", config_entry=lamp.entry)
    await hass.config_entries.async_setup(lamp.entry.entry_id)
    await hass.async_block_till_done()
    # Its title follows its address too.
    assert lamp.entry.title == f"Yeelight Cube ({lamp.ip})"
    assert registry.async_get_entity_id(platform, DOMAIN, f"yeelight_cube_{lamp.entry.entry_id}{suffix}")


# ── a stuck lamp brought back ───────────────────────────────────────────

@pytest.mark.parametrize(("drops", "answers_at"), [(0, 3), (1, 3), (0, None)])
async def test_the_recovery_sweep(socket_enabled, drops, answers_at):
    """It stops at the size the lamp answers, opens a dropped connection
    again, and gives up after the last size."""
    from pytest_socket import socket_allow_hosts
    socket_allow_hosts(["127.0.0.1"], allow_unix_socket=True)
    seen, dropped = [], []

    async def serve(reader, writer):
        while line := await reader.readline():
            if len(dropped) < drops:
                dropped.append(line)
                break
            seen.append(line)
            writer.write(b'not json\r\n{"method":"props"}\r\n')
            if len(seen) == answers_at:
                number = line.split(b'"id":')[1].split(b",")[0]
                writer.write(b'{"id":' + number + b',"result":["ok"]}\r\n')
                writer.write(b'{"id":' + number + b',"result":["ok"]}\r\n')
            await writer.drain()
        writer.close()

    server = await asyncio.start_server(serve, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    with patch.object(link_recovery, "COMMANDS_PER_CONNECTION", 5):
        started = time.monotonic()
        size = await link_recovery.realign("127.0.0.1", port, answer_wait=0.02)
    server.close()
    assert time.monotonic() - started < 10
    if answers_at:
        assert size == link_recovery.candidate_sizes()[answers_at - 1] and len(seen) == answers_at
    else:
        assert size is None and len(seen) == len(link_recovery.candidate_sizes())
