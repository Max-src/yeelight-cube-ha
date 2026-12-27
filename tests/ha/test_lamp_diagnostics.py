"""The diagnostics file and the diagnostic actions, on a simulated lamp."""
import json

import pytest
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.json import json_dumps

from custom_components.yeelight_cube.diagnostics import (
    async_get_config_entry_diagnostics,
    async_get_device_diagnostics,
)


async def test_the_diagnostics_tell_the_lamp_without_naming_it(hass, lamp, act):
    lamp.light.lamp_client.capabilities["name"] = "Bedroom"
    await act("set_custom_text", text="SECRET")
    device = next(iter(dr.async_entries_for_config_entry(dr.async_get(hass), lamp.entry.entry_id)))
    found = await async_get_device_diagnostics(hass, lamp.entry, device)
    text = json_dumps(found)
    for secret in (lamp.ip, "1234abcd", "SECRET", "Bedroom"):
        assert secret not in text, secret
    data = json.loads(text)
    assert data["lamp"]["device"]["model"] == "CubeLite"
    assert data["lamp"]["available"] is True
    assert data["lamp"]["state"]["matrix_lit_pixels"] > 0
    assert "matrix_colors" not in data["lamp"]["state"]
    assert data["collections"] == {"palettes_v2": 0, "pixel_arts": 0, "clock_presets": 0}


async def test_the_diagnostics_of_a_lamp_not_set_up(hass, lamp):
    await hass.config_entries.async_unload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert (await async_get_config_entry_diagnostics(hass, lamp.entry))["lamp"] is None


async def test_a_raw_effect_is_sent_as_it_is(lamp, act, state):
    lamp.clear()
    answer = await act("send_fx_effect", response=True, mode=1, style_id=0, rate=50, color=255, data_bytes=[1, 2])
    assert answer["ok"] is True
    effect, style, apply, config = lamp.sent("set_fx_effect")[-1]
    assert (effect, style) == (1, 0)
    assert config == {"mode": 1, "mixer": 0, "data": "AQI=", "color": [255], "rate": 50}


async def test_a_raw_clock_gets_its_data_and_can_be_kept(lamp, act, state):
    answer = await act("send_fx_effect", response=True, style_id=4, persist=True)
    assert (answer["ok"], answer["persisted"]) == (True, True)
    params = lamp.sent("set_fx_effect")[-1]
    assert params[0] == 40 and params[3]["data"]
    assert state()["mode"] == "Clock"
    # Raw parameters as given, a color flow on a lamp turned on first.
    lamp.clear()
    answer = await act("send_fx_effect", response=True, method="start_cf", params=[1, 0, "500,1,255,100"])
    assert (answer["ok"], answer["persisted"]) == (True, False)
    assert lamp.methods()[-2:] == ["set_power", "start_cf"]


async def test_a_raw_native_effect_is_shown_by_the_light(lamp, act, state):
    from custom_components.yeelight_cube.effect_catalog import NATIVE_EFFECTS

    name, spec = next((name, spec) for name, spec in NATIVE_EFFECTS.items() if name == "Waves")
    answer = await act(
        "send_fx_effect", response=True, persist=True,
        params=[spec["effect_id"], 0, 4, {"mode": spec["mode"], "mixer": 0}],
    )
    assert answer["persisted"] is True
    assert (state()["mode"], state()["native_effect"]) == ("Native Effect", "Waves")


async def test_a_lamp_that_refuses_a_raw_command(lamp, act):
    await lamp.stop()
    for service, data in (
        ("send_fx_effect", {"mode": 1}), ("query_raw", {"method": "get_prop"}),
        ("bulb_call", {"member": "set_rgb", "args": [255, 0, 0]}), ("set_default", {}),
    ):
        answer = await act(service, response=True, **data)
        assert answer["ok"] is False, service
        assert answer["error"], service


async def test_a_raw_query_returns_the_answer(lamp, act):
    lamp.props = {"power": "on", "bright": "50"}
    answer = await act("query_raw", response=True, method="get_prop", params=["power", "bright"])
    assert answer["ok"] is True
    assert answer["parsed"]["result"] == ["on", "50"]


async def test_the_capabilities_and_the_library_s_members(lamp, act):
    answer = await act("get_capabilities", response=True)
    assert answer["capabilities"]["model"] == "CubeLite"
    answer = await act("bulb_call", response=True, member="music_mode")
    assert (answer["ok"], answer["value"]) == (True, False)
    lamp.clear()
    answer = await act("bulb_call", response=True, member="set_rgb", args=[255, 0, 0], kwargs={"light_type": 0})
    assert (answer["ok"], answer["args"]) == (True, [255, 0, 0])
    assert lamp.sent("set_rgb")[0][0] == 0xFF0000
    answer = await act("bulb_call", response=True, member="set_power_mode", args=[1])
    assert answer["ok"] is True
    answer = await act("bulb_call", response=True, member="start_music")
    assert answer["ok"] is False and "set_rgb" in answer["allowed"]


async def test_the_lamp_s_default_and_the_tcp_connection(lamp, act, state):
    assert (await act("set_default", response=True))["ok"] is True
    assert "set_default" in lamp.methods()
    assert state()["connection"] == "udp"
    answer = await act("force_tcp", response=True, minutes=1)
    assert answer == {lamp.light.entity_id: "tcp"}
    assert state()["connection"] == "tcp"
    lamp.clear()
    await act("set_custom_text", text="TCP")
    assert lamp.frames()
    await act("force_tcp", response=True, minutes=0)
    assert state()["connection"] == "udp"


@pytest.mark.parametrize("member", ["model", "last_properties", "capabilities"])
async def test_a_member_that_is_only_read(lamp, act, member):
    assert (await act("bulb_call", response=True, member=member))["ok"] is True
