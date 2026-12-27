"""What the integration sends over TCP, and what it does when the lamp
refuses, closes the connection, stops answering or goes away, in Home
Assistant on a simulated lamp."""
import asyncio
import time
from unittest.mock import AsyncMock, patch

import pytest
from yeelight import BulbException

from conftest import set_up, settle, until
from custom_components.yeelight_cube.lamp_protocol import CubeConnectionError

BLOCK = "custom_components.yeelight_cube"
QUOTA = {"code": -1, "message": "client quota exceeded"}


@pytest.fixture
def client(lamp):
    """The lamp's client with every command over TCP, without the pauses
    between them (the lamp's quota)."""
    client = lamp.light.lamp_client
    client.force_tcp(600)
    lamp.clear()
    with patch(f"{BLOCK}.lamp_client_tcp.TCP_COMMAND_INTERVAL", 0), \
            patch(f"{BLOCK}.lamp_client_tcp.TCP_QUOTA_PAUSE", 0), \
            patch(f"{BLOCK}.lamp_client_bulb.RECONNECT_COOLDOWN_INITIAL", 0):
        yield client


async def test_a_command_over_tcp_is_answered(lamp, client):
    assert (await client.send_command_with_recovery("set_bright", [40]))["result"] == ["ok"]
    assert lamp.sent("set_bright") == [[40]]
    assert client.is_connected() and client.consecutive_failures == 0


async def test_a_connection_closed_after_a_command_is_a_success(lamp, client):
    lamp.closes = True
    client._consecutive_failures, client._device_unreachable = 1, True
    client._reconnect_cooldown = 0
    assert await client.send_command_with_recovery("set_bright", [41]) == {"result": "ok"}
    assert lamp.sent("set_bright") == [[41]]
    assert client.consecutive_failures == 0


@pytest.mark.parametrize("error", [
    QUOTA, {"code": 6, "message": "illegal request"}, {"code": -5000, "message": "general error"},
])
async def test_a_refusal_over_tcp_is_raised_and_the_next_command_goes(lamp, client, error):
    lamp.refuse["set_bright"] = error
    with pytest.raises(BulbException):
        await client.send_command_with_recovery("set_bright", [42])
    assert client.consecutive_failures == 1
    lamp.refuse.clear()
    await client.send_command_with_recovery("set_bright", [43])
    assert lamp.sent("set_bright") == [[42], [43]]
    assert client.consecutive_failures == 0


async def test_a_lamp_that_is_gone_is_not_asked_at_every_command(lamp, client):
    client._drop_library_socket()
    await lamp.stop()
    with pytest.raises(CubeConnectionError):
        await client.send_command_with_recovery("set_bright", [10])
    # Within its pause: not even tried.
    with pytest.raises(CubeConnectionError, match="cooldown"):
        await client.send_command_with_recovery("set_bright", [11])
    assert client.consecutive_failures == 1 and not client.is_connected()
    # The pause over: checked first, and it gets longer.
    before = client.reconnect_cooldown
    for _ in range(4):
        client._last_reconnect_attempt = 0
        assert client.is_connected()
        with pytest.raises(CubeConnectionError, match="unreachable"):
            await client.send_command_with_recovery("set_bright", [12])
    assert client.reconnect_cooldown > before
    # Back: the next command goes through and ends the pauses.
    await lamp.start()
    client._last_reconnect_attempt = 0
    await client.send_command_with_recovery("set_bright", [13])
    assert lamp.sent("set_bright") == [[13]]
    assert client.consecutive_failures == 0


async def test_a_reconnection_is_made_once(client):
    client._connection_healthy = False
    answers = await asyncio.gather(client._graceful_reconnect(), client._graceful_reconnect())
    assert answers == [True, True]
    client._failed_commands_window = [time.time()] * 6
    await client._check_connection_health()
    assert client._connection_healthy is False


@pytest.mark.parametrize(("error", "raised"), [
    (AttributeError("'NoneType' object has no attribute 'send'"), CubeConnectionError),
    (AttributeError("no such member"), AttributeError),
    (RuntimeError("unexpected"), RuntimeError),
])
async def test_an_error_of_the_library_is_counted_and_raised(client, error, raised):
    with patch.object(client.device, "send_command", side_effect=error), pytest.raises(raised):
        await client.send_command_with_recovery("set_bright", [10])
    assert client.consecutive_failures == 1


async def test_frames_go_on_one_tcp_connection(lamp, client):
    await client.send_command_fast("activate_fx_mode", [{"mode": "direct"}])
    first = client._fast_socket
    await client.draw_matrices_fast("AAAA")
    assert client._fast_socket is first
    await until(lambda: lamp.methods() == ["activate_fx_mode", "update_leds"])
    # Direct mode again needs a connection of its own.
    await client.send_command_fast("activate_fx_mode", [{"mode": "direct"}])
    assert client._fast_socket is not first
    await until(lambda: lamp.methods() == ["activate_fx_mode", "update_leds", "activate_fx_mode"])


async def test_a_refused_or_lost_connection_is_opened_again(lamp, client):
    await client.send_command_fast("set_bright", [10])
    await until(lambda: len(lamp.sent("set_bright")) == 1)
    # Refused for its quota: the connection is kept.
    lamp.refuse["set_bright"] = QUOTA
    await client.send_command_fast("set_bright", [11])
    await asyncio.sleep(0.05)
    kept = client._fast_socket
    lamp.refuse["set_bright"] = {"code": 6, "message": "illegal request"}
    await client.send_command_fast("set_bright", [12])
    assert client._fast_socket is kept
    await asyncio.sleep(0.05)
    # Refused for another reason: direct mode may be lost, a new connection.
    lamp.refuse.clear()
    client._just_reconnected = False
    await client.send_command_fast("set_bright", [13])
    assert client._fast_socket is not kept and client._just_reconnected
    # Closed by the lamp: opened again too.
    lamp.closes = True
    await client.send_command_fast("set_bright", [14])
    await asyncio.sleep(0.05)
    lamp.closes = False
    await client.send_command_fast("set_bright", [15])
    await until(lambda: lamp.sent("set_bright")[-1] == [15])


async def test_a_frame_to_a_lamp_that_is_gone_fails(lamp, client):
    client.close_fast_socket()
    await lamp.stop()
    with pytest.raises(CubeConnectionError, match="Could not send"):
        await client.send_command_fast("set_bright", [10])
    assert client.consecutive_failures == 1 and client._fast_socket is None


async def test_a_raw_command_tells_a_refusal_only_when_asked(lamp, client):
    lamp.refuse["set_default"] = QUOTA
    await client.send_raw_command("set_default")
    with pytest.raises(BulbException):
        await client.send_raw_command("set_default", check_reply=True)
    client.force_tcp(0)
    await client.send_raw_command("set_default")
    with pytest.raises(BulbException):
        await client.send_raw_command("set_default", check_reply=True)
    with pytest.raises(BulbException):
        await client.send_command_with_recovery("set_default")
    client._just_reconnected = False
    assert await client.send_command_fast("set_default") is True
    assert client._just_reconnected


async def test_the_lamp_s_effect_mode_is_left_before_music(lamp, client):
    client.fx_mode_flag_maybe_set = True
    assert await client.clear_fx_mode_flag() is True
    assert "deactivate_fx_mode" in lamp.methods()
    assert await client.clear_fx_mode_flag() is False


async def test_a_network_that_blocks_udp_uses_tcp_and_comes_back(hass, simulated):
    lamp = await simulated()
    lamp.silent_udp = True
    with patch(f"{BLOCK}.lamp_client_tcp.TCP_COMMAND_INTERVAL", 0):
        await set_up(hass, lamp)
        await until(lambda: lamp.frames(), timeout=20)
        await settle(hass, lamp)
        assert hass.states.get(lamp.light.entity_id).attributes["connection"] == "tcp"
        lamp.silent_udp = False
        lamp.light.lamp_client.force_tcp(0)
        lamp.light.lamp_client._udp_retry_at = 0
        lamp.clear()
        await lamp.light.async_force_refresh()
        await settle(hass, lamp)
    assert lamp.light.lamp_client.transport == "udp" and lamp.frames()


# ── the brightness alone (the calibration wizard's), when it cannot be sent

async def test_a_brightness_not_sent_is_sent_once_the_lamp_is_back(lamp, act):
    client = lamp.light.lamp_client
    send = client.send_command_fast
    with patch.object(client, "send_command_fast", AsyncMock(side_effect=CubeConnectionError("gone"))):
        await act("set_brightness", brightness=20, bypass_lock=True)
        assert lamp.light._pending_brightness[0] == lamp.light._brightness
    assert client.send_command_fast == send
    lamp.clear()
    await until(lambda: lamp.light._pending_brightness is None)
    await until(lambda: lamp.sent("set_bright"))


async def test_a_brightness_waits_while_the_connection_is_down(lamp, act):
    client = lamp.light.lamp_client
    with patch.object(client, "is_connected", return_value=False):
        await act("set_brightness", brightness=30, bypass_lock=True)
        pending, _ = lamp.light._pending_brightness
        # Older than 30 s: not sent any more.
        lamp.light._pending_brightness = (pending, time.time() - 31)
        await until(lambda: lamp.light._pending_brightness is None)


async def test_an_older_brightness_does_not_replace_a_newer_one(lamp):
    light = lamp.light
    lamp.clear()
    light._pending_brightness = (10, time.time() - 1)
    light._last_successful_brightness = (time.time(), 90)
    light._start_brightness_retry_task()
    await until(lambda: light._pending_brightness is None)
    assert not lamp.sent("set_bright")


@pytest.mark.parametrize("connected", [True, False])
async def test_a_brightness_that_keeps_failing_is_given_up_or_kept(lamp, connected):
    light = lamp.light
    light._pending_brightness = (10, time.time())
    with patch.object(light, "set_brightness", AsyncMock(side_effect=RuntimeError("no"))) as sent, \
            patch.object(light.lamp_client, "is_connected", side_effect=[True] + [connected] * 50):
        light._start_brightness_retry_task()
        await until(lambda: sent.await_count)
        await asyncio.sleep(0.05)
        assert (light._pending_brightness is None) is connected
        light._pending_brightness = None
    await until(lambda: light._brightness_retry_task.done())


async def test_a_brightness_the_lamp_refuses_is_only_logged(lamp, act, caplog):
    client = lamp.light.lamp_client
    with patch.object(client, "send_command_fast", AsyncMock(side_effect=BulbException("invalid"))):
        await act("set_brightness", brightness=22, bypass_lock=True)
    assert "Unexpected error sending hardware brightness" in caplog.text
    assert lamp.light._pending_brightness is None
    for error, text in ((QUOTA, "Rate limit exceeded"), ("odd", "Unexpected error: odd")):
        with patch.object(lamp.light, "_apply_brightness_only", AsyncMock(side_effect=BulbException(error))):
            lamp.light._last_hardware_brightness = None
            await act("set_brightness", brightness=24, bypass_lock=True)
        assert text in caplog.text


async def test_a_brightness_draws_in_full_when_it_must(lamp, act):
    light = lamp.light
    for change in (lambda: setattr(light, "_base_matrix_colors", None), light._direct_mode_lost):
        change()
        light._last_hardware_brightness = None
        lamp.clear()
        await act("set_brightness", brightness=26, bypass_lock=True)
        assert lamp.frames()
