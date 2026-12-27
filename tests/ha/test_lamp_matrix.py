"""A Cube Matrix in Home Assistant: a simulated one over the LAN (its music
connection), and what it is sent over Matter (the Matter channel replaced by
one that records the commands)."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.exceptions import HomeAssistantError
from voluptuous import Invalid
from pytest_homeassistant_custom_component.common import MockConfigEntry

from conftest import set_up, settle, until
from custom_components.yeelight_cube import music_channel
from custom_components.yeelight_cube.const import CONF_IP, CONF_MODEL, DOMAIN
from custom_components.yeelight_cube.input_error import InputError

BLOCK = "custom_components.yeelight_cube"
LAYOUT = {"cube_topology": "2,2,2,2,0,0,0,0,", "rotation_angle": "0", "strip_lenth": "100", "show_off_mode": "0"}


@pytest.fixture(autouse=True)
def without_pauses():
    """The pauses between commands (the lamp's quota) left out."""
    with patch(f"{BLOCK}.lamp_client_tcp.MATRIX_TCP_INTERVAL", 0), \
            patch(f"{BLOCK}.light_matrix_settings.MODULES_BLANK_SETTLE", 0), \
            patch(f"{BLOCK}.light_matrix_settings.MUSIC_CLOSE_SETTLE", 0):
        yield


@pytest.fixture
async def lamp(hass, simulated):
    """One simulated Cube Matrix of 4 modules, set up."""
    lamp = await simulated(model="CubeMatrix", props=dict(LAYOUT))
    await set_up(hass, lamp)
    return lamp


@pytest.fixture
def matter(lamp):
    """The lamp linked over Matter: what it is sent there."""
    channel = SimpleNamespace(
        backend="server", reason=None, async_command=AsyncMock(return_value=None), async_write=AsyncMock(),
    )
    light = lamp.light
    with patch.object(type(light), "matrix_matter_ready", lambda self: not self.matrix_demo_mode), \
            patch.object(light, "_matter_commands", channel):
        yield channel


def commands(channel):
    return [call.args[1] for call in channel.async_command.await_args_list]


async def test_a_cube_matrix_draws_on_its_music_connection(hass, lamp, act, state):
    assert lamp.light.is_cube_matrix and lamp.light.device_profile.modules == 4
    await act("set_custom_text", text="A")
    assert "set_music" in lamp.methods()
    await until(lambda: lamp.frames())
    assert len(lamp.frames()[-1]) == 100
    # A later command goes on the connection already open.
    opened = len(lamp.sent("set_music"))
    await act("set_custom_text", text="B")
    assert len(lamp.sent("set_music")) == opened


async def test_a_cube_matrix_that_cannot_connect_back_is_reported(hass, simulated):
    lamp = await simulated(model="CubeMatrix", props=dict(LAYOUT))
    lamp.connects_back = False
    with patch(f"{BLOCK}.music_channel.CONNECT_BACK_TIMEOUT", 0.1):
        await set_up(hass, lamp)
        await until(lambda: lamp.light.lamp_client._udp.connect_back_failed)
        assert not lamp.frames()
        # A command that is no frame goes over TCP.
        lamp.clear()
        await lamp.light.lamp_client.send_command_fast("set_bright", [30])
        answer = await lamp.light.lamp_client.send_command_with_recovery("set_bright", [31])
        assert answer == {"result": ["ok"]} and lamp.sent("set_bright") == [[30], [31]]
        with pytest.raises(Exception, match="music connection only"):
            await lamp.light.lamp_client.draw_matrices_fast("AAAA")


async def test_a_music_connection_the_lamp_closes_is_opened_again(lamp, act):
    channel = lamp.light.lamp_client._udp
    await act("set_custom_text", text="A")
    assert await channel.ping()
    for writer in list(lamp._writers):
        writer.close()
    await until(lambda: not channel.is_open)
    assert await channel.ping()  # direct mode is on: opened again
    channel.close()
    channel.session_setup = []
    assert not await channel.ping()
    with pytest.raises(music_channel.NotOpen):
        await channel.request("set_bright", [10])
    assert (await channel.request("get_prop", ["rotation_angle"]))["result"] == ["0"]
    assert await channel.request("set_music", [0]) == {"result": ["ok"]}


async def test_a_refused_music_connection_and_a_lamp_that_does_not_answer(lamp):
    channel = music_channel.MusicChannel(lamp.ip)
    lamp.refuse["set_music"] = {"code": -1, "message": "refused"}
    with pytest.raises(music_channel.UdpUnavailable, match="refused"):
        await channel.request("update_leds", ["AAAA"])
    with patch(f"{BLOCK}.music_channel.local_address_for", side_effect=OSError("no route")), \
            pytest.raises(music_channel.UdpUnavailable, match="no route"):
        await channel.request("update_leds", ["AAAA"])
    lamp.props = {}  # get_prop unanswered
    with patch(f"{BLOCK}.music_channel.TCP_ANSWER_TIMEOUT", 0.05), \
            patch(f"{BLOCK}.music_channel.tcp_request", AsyncMock(return_value=None)), \
            pytest.raises(music_channel.UdpUnavailable, match="no answer"):
        await channel.request("get_prop", ["power"])
    assert await music_channel.tcp_request(lamp.ip, "get_prop", ["power"], timeout=0.1) is None
    assert await music_channel.tcp_request("127.0.0.9", "get_prop", ["power"], timeout=0.1) is None


@pytest.mark.parametrize(("props", "model"), [(LAYOUT, "CubeMatrix"), ({}, None)])
async def test_a_lamp_of_an_early_entry_is_asked_its_model(hass, simulated, props, model):
    lamp = await simulated(props=dict(props))
    lamp.entry = MockConfigEntry(domain=DOMAIN, unique_id="1234abcd", title="Cube", data={CONF_IP: lamp.ip})
    lamp.entry.add_to_hass(hass)
    lamp.capabilities.pop("model")
    with patch("yeelight.Bulb.get_capabilities", return_value=None), \
            patch(f"{BLOCK}.lamp_client.MATRIX_READ_TIMEOUT", 0.05):
        for start in range(1, 6):
            assert await hass.config_entries.async_setup(lamp.entry.entry_id)
            lamp.light = lamp.entry.runtime_data.light
            await settle(hass, lamp)
            if lamp.entry.data.get(CONF_MODEL):
                break
            await hass.config_entries.async_unload(lamp.entry.entry_id)
    # A Cube Matrix answers at once; a Cube Lite never, and is asked a few times.
    assert lamp.entry.data[CONF_MODEL] == (model or "CubeLite")
    assert (start == 1) is (model is not None)


async def test_effects_and_the_clock_are_the_lamp_s_own_over_matter(hass, lamp, act, state, matter):
    await act("set_native_effect", effect="Rainbow")
    assert commands(matter)
    assert lamp.light._matrix_shown is not None
    before = len(commands(matter))
    await act("set_clock_style", style="White")
    assert len(commands(matter)) > before
    # Frozen: a still drawing of what it showed; its digits go on.
    with patch(f"{BLOCK}.light_matrix.FROZEN_CLOCK_TICK", 0.05):
        await act("freeze_display")
        assert state()["display_frozen"] is True
        before = len(commands(matter))
        first = lamp.light._matrix_held_frame()
        frames = iter([list(reversed(first)), first])
        with patch.object(lamp.light, "_matrix_held_frame", lambda: next(frames, first)):
            await until(lambda: len(commands(matter)) > before)
        # Not reached: drawn again at the next change.
        with patch.object(lamp.light, "_execute_hardware_op", AsyncMock(side_effect=OSError("gone"))) as sent, \
                patch.object(lamp.light, "_matrix_held_frame", lambda: [(sent.await_count, 1, 1)] * 100):
            await until(lambda: sent.await_count > 1)
        lamp.light._set_display_frozen(False)
        await until(lambda: lamp.light._matrix_freeze_task.done())


async def test_a_freeze_the_lamp_does_not_take_is_not_shown(lamp, act, state, matter):
    await act("set_native_effect", effect="Rainbow")
    with patch.object(lamp.light, "_draw_matrix_held_frame", AsyncMock(side_effect=OSError("gone"))) as drawn:
        await act("freeze_display")
        assert drawn.await_count
    assert state()["display_frozen"] is False


async def test_what_matter_refuses_goes_over_the_lan(lamp, act, matter, caplog):
    lamp.clear()
    matter.async_command.side_effect = OSError("no Matter")
    await act("set_custom_text", text="C")
    assert "sent over the LAN" in caplog.text
    await until(lambda: lamp.frames())
    await act("set_native_effect", effect="Rainbow")
    assert lamp.light._matrix_native_refused
    light = lamp.light
    # Tried again later, the lamp shows it itself.
    assert light._retry_matrix_native() is False
    matter.async_command.side_effect = None
    light._matrix_refused_at -= 10_000
    before = len(commands(matter))
    assert light._retry_matrix_native() is True
    await until(lambda: len(commands(matter)) > before)
    assert light._retry_matrix_native() is False


async def test_the_brightness_goes_over_matter(lamp, act, matter):
    light = lamp.light
    with patch.object(light, "matrix_brightness_over_matter", lambda: True), \
            patch.object(light, "matrix_send_brightness", AsyncMock()) as sent:
        await act("set_brightness", brightness=35, bypass_lock=True)
        assert sent.await_args.args[0] == light._last_hardware_brightness
        sent.side_effect = OSError("gone")
        light._last_hardware_brightness = None
        await act("set_brightness", brightness=36, bypass_lock=True)
        assert light._pending_brightness is not None
        sent.side_effect = None
        await until(lambda: light._pending_brightness is None)


async def test_the_modules_are_written_and_the_layout_follows(hass, lamp, act, matter):
    light = lamp.light
    await act("set_custom_text", text="A")
    with patch.object(light, "matrix_send_power", AsyncMock()) as power:
        await act("set_matrix_modules", modules=["matrix", "matrix", "matrix"])
    # Fewer modules: off while the list is written, then on.
    assert [call.args[0] for call in power.await_args_list] == [False, True]
    assert "updateTopology" in commands(matter)
    assert light.device_profile.modules == 3
    with patch.object(light, "matrix_matter_ready", lambda: False), pytest.raises(HomeAssistantError):
        await act("set_matrix_modules", modules=["matrix"])
    for modules in ([], ["cube"]):
        with pytest.raises(InputError):
            await light.async_set_matrix_modules(modules)
    # The longest list the lamp takes, no more.
    await act("set_matrix_modules", modules=["matrix"] * 8)
    assert light.device_profile.modules == 8
    with pytest.raises(Invalid):
        await act("set_matrix_modules", modules=["matrix"] * 9)
    with pytest.raises(HomeAssistantError):
        await act("set_button_effects", effects=["Rainbow"])
    # A drawing keeps its place when the lamp gets wider.
    light._matrix_modules_changed([2] * 3)
    light._custom_pixels = [{"position": 20, "color": [255, 0, 0]}]
    light._matrix_modules_changed([2] * 6)
    assert light.device_profile.width == 30 and light._custom_pixels[0]["position"] == 30
    light._matrix_modules_changed("unread")
    assert light.device_profile.width == 30
    await settle(hass, lamp)


async def test_what_the_lamp_does_when_powered_goes_over_matter(lamp, matter):
    light = lamp.light
    await light.async_set_matrix_power_on("off")
    assert matter.async_write.await_args.args[1] == 0 and light._matrix_power_on == "off"
    with pytest.raises(ValueError):
        await light.async_set_matrix_power_on("maybe")
    with patch.object(light, "matrix_matter_ready", lambda: False), pytest.raises(Exception, match="power_on|Matter"):
        await light.async_set_matrix_power_on("on")
    assert light._matrix_power_on == "off"


async def test_a_lite_takes_no_modules(hass, simulated):
    lamp = await simulated()
    await set_up(hass, lamp)
    with pytest.raises(InputError):
        await lamp.light.async_set_matrix_modules(["matrix"])


async def test_the_demo_loop_is_read_over_the_lan(hass, lamp, act, matter):
    light = lamp.light
    await act("set_native_effect", effect="Rainbow")
    lamp.props["show_off_mode"] = "1"
    light._matrix_demo_read_at = None
    light._check_matrix_demo()
    light._check_matrix_demo()  # one read at a time
    await until(lambda: light.matrix_demo_mode)
    await settle(hass, lamp)
    await until(lambda: lamp.frames())  # streamed: its own effects are the loop's
    lamp.props["show_off_mode"] = "0"
    light._matrix_demo_read_at = None
    light._check_matrix_demo()
    await until(lambda: not light.matrix_demo_mode)
    light._check_matrix_demo()  # not before DEMO_READ_INTERVAL
    assert light._matrix_demo_task is None


async def test_the_lamp_s_restart_shows_the_content_again(hass, lamp, act, matter):
    light = lamp.light
    await act("set_native_effect", effect="Rainbow")

    async def shown_again(does):
        before = len(commands(matter))
        does()
        await settle(hass, lamp)
        return len(commands(matter)) > before

    assert light.matrix_redraw_waits_for_restart()
    assert await shown_again(light._matrix_lamp_restarted)
    # Seen while its LAN was away: the health check's turn redraws.
    light._outage_since = 1.0
    assert not await shown_again(light._matrix_lamp_restarted)
    light._outage_since = None
    assert await shown_again(light.matrix_await_restart)
    # No restart reported: sent again after a while anyway.
    with patch(f"{BLOCK}.light_matrix_follow.MATRIX_RESTART_FALLBACK", 0.05):
        before = len(commands(matter))
        light.matrix_await_restart()
        light.matrix_await_restart()
        await until(lambda: len(commands(matter)) > before)
    light._external_display = True
    assert not await shown_again(light._matrix_lamp_restarted)
    light._external_display = False
    # Its button started an effect, taken back: it was its start-up effect.
    light._matrix_followed(42)
    assert light._native_effect == "Waves"
    light._matrix_lamp_restarted()
    assert light._native_effect == "Rainbow"
    await settle(hass, lamp)
    light._matrix_power_on = "off"
    assert not await shown_again(light._matrix_lamp_restarted)
    assert hass.states.get(light.entity_id).state == "off"
    light._matrix_power_on = "on"
    assert not await shown_again(light._matrix_lamp_restarted)


async def test_a_matrix_back_after_an_outage_waits_for_its_restart(hass, lamp, act, matter):
    light = lamp.light
    await act("set_native_effect", effect="Rainbow")
    before = len(commands(matter))
    await light._async_lamp_back(120.0)
    assert light._matrix_redraw_due and len(commands(matter)) == before
    light._matrix_redraw_due = False
    light._external_display = True
    await light._async_lamp_back(None)
    light._external_display = False
    light._matrix_power_on = "off"
    await light._async_lamp_back(5.0)
    assert light.is_on is False and len(commands(matter)) == before


async def test_the_lamp_s_own_changes_are_followed(hass, lamp, act):
    light = lamp.light
    light._matrix_followed(14_000)  # an effect without a name
    assert light._mode == "Solid Color"
    from custom_components.yeelight_cube.light_matrix_follow import CLOCK_EFFECT
    light._matrix_followed(CLOCK_EFFECT)
    light._matrix_followed(CLOCK_EFFECT)
    assert light._mode == "Clock"
    # Read over Matter when the LAN did not tell at setup.
    link = SimpleNamespace(linked=True, values={}, async_read_live=AsyncMock(return_value=[2, 2, 2, 0, 0, 0, 0, 0]))
    with patch.object(light, "_matter", link), patch.object(light, "_async_check_problems"), \
            patch.object(light, "async_write_ha_state"):
        await light._async_poll_matrix_modules()
        assert light.device_profile.modules == 3
        link.async_read_live.return_value = 1
        await light._matrix_read_rotation()
    with patch.object(light, "_matter", None):
        await light._async_poll_matrix_modules()
        await light._matrix_read_modules()
    light._matrix_rotated(True)
    light._matrix_rotated(7)
    await settle(hass, lamp)


async def test_all_the_effects_have_a_way_to_the_lamp(hass, lamp, act, matter):
    from custom_components.yeelight_cube.effect_catalog import ALL_NATIVE_EFFECTS
    light = lamp.light
    light._mode = "Native Effect"
    own = streamed = 0
    for effect in ALL_NATIVE_EFFECTS:
        light._native_effect = effect
        for mode in ("normal", "palette", "rainbow"):
            light._native_effect_color_mode = mode
            command = light._matrix_effect_command()
            own += command is not None
            streamed += command is None
            assert command is None or command[0] in ("setEffect", "setPresetsEffect")
    assert own and streamed
    light._mode = "Clock"
    for style in range(1, 12):
        light._native_clock_style = style
        light._matrix_clock_command()
    light._mode = "Solid Color"
    assert light.matrix_native_command() is None
    await asyncio.sleep(0)
