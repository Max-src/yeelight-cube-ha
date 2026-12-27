"""The lamp's own effects and clock, their rotation and favourites, in Home
Assistant on a simulated lamp."""
import pytest
from homeassistant.exceptions import ServiceValidationError

from conftest import settle, until
from custom_components.yeelight_cube.effect_catalog import ALL_NATIVE_EFFECTS

NAMES = ("Rainbow", "Waves", "Ribbon")


def effect_ids(lamp):
    return [params[0] for params in lamp.sent("set_fx_effect")]


async def test_an_effect_with_its_settings(lamp, act, state):
    await act("set_native_effect", effect="Rainbow", speed=60)
    assert (state()["mode"], state()["native_effect"], state()["native_effect_speed"]) == ("Native Effect", "Rainbow", 60)
    assert effect_ids(lamp)[-1] == ALL_NATIVE_EFFECTS["Rainbow"]["effect_id"]
    # Settings alone, for later: nothing sent.
    await act("set_mode", mode="Solid Color")
    lamp.clear()
    await act("set_native_effect", effect="Waves", activate=False)
    assert not lamp.sent("set_fx_effect")


@pytest.mark.parametrize(("data", "error"), [
    ({"effect": "No such effect"}, "unknown_effect"),
    ({"effect": "Flowing Fire"}, "animation_needs_matter"),
])
async def test_an_effect_that_cannot_be_shown_is_refused(lamp, act, data, error):
    if data["effect"] not in ALL_NATIVE_EFFECTS and error != "unknown_effect":
        data = {"effect": next(name for name, spec in ALL_NATIVE_EFFECTS.items() if spec.get("animation"))}
    with pytest.raises(ServiceValidationError) as refused:
        await act("set_native_effect", **data)
    assert refused.value.translation_key == error


async def test_a_setting_an_effect_lacks_is_refused(lamp, act):
    def without(flag):
        return next(
            name for name, spec in ALL_NATIVE_EFFECTS.items()
            if not spec.get(flag) and not spec.get("animation") and not spec.get("hidden")
        )

    for flag, data in (("speed", {"speed": 50}), ("intensity", {"intensity": 50})):
        with pytest.raises(ServiceValidationError) as refused:
            await act("set_native_effect", effect=without(flag), **data)
        assert refused.value.translation_key == f"no_{flag}"
    with pytest.raises(ServiceValidationError) as refused:
        await act("set_native_effect", effect=without("directions"), direction="Up")
    assert refused.value.translation_key == "no_direction"


async def test_the_clock_and_its_settings(lamp, act, state):
    await act("set_clock_style", style="White", content="time_date", twelve_hour=True, colon_blink=False)
    assert (state()["mode"], state()["clock_style"], state()["clock_content"]) == ("Clock", "White", "time_date")
    plain = lamp.sent("set_fx_effect")[-1]
    await act("set_clock_style", color=[255, 120, 0])
    assert lamp.sent("set_fx_effect")[-1] != plain
    await act("set_clock_style", color="clear")
    assert lamp.sent("set_fx_effect")[-1] == plain
    await act("set_clock_style", style="4", color_mode="normal", activate=False)
    for style in (999, "No such style"):
        with pytest.raises(ServiceValidationError) as refused:
            await act("set_clock_style", style=style)
        assert refused.value.translation_key == "unknown_clock_style"


async def test_what_the_lamp_shows_itself_can_be_frozen(lamp, act, state):
    with pytest.raises(ServiceValidationError) as refused:
        await act("freeze_display")  # a text
    assert refused.value.translation_key == "freeze_needs_effect"
    await act("set_native_effect", effect="Rainbow")
    await act("freeze_display")
    assert state()["display_frozen"] is True
    assert lamp.sent("set_fx_effect")[-1][0] == 64
    await act("set_clock_style", style="White")
    await act("freeze_display")
    assert lamp.sent("set_fx_effect")[-1][3]["mixer"] == 64


async def test_a_rotation_shows_each_effect_in_turn(hass, lamp, act, state):
    await act("start_effect_rotation", items=list(NAMES), interval=1)
    await until(lambda: state()["effect_rotation"]["active"])
    await until(lambda: len(set(effect_ids(lamp))) == 3, timeout=8)
    assert state()["rotation_intervals"] == {"native": 1}
    await act("stop_effect_rotation")
    assert state()["effect_rotation"]["active"] is False
    lamp.clear()
    # Slowly now: only a skip changes it.
    await act("start_effect_rotation", items=list(NAMES), interval=600)
    await until(lambda: effect_ids(lamp))
    shown = state()["native_effect"]
    await act("skip_effect_rotation")
    await until(lambda: state()["native_effect"] != shown)
    await act("set_rotation_interval", kind="native", interval=900)
    assert state()["effect_rotation"]["interval"] == 900
    # Something else shown ends it.
    await act("set_mode", mode="Solid Color")
    assert state()["effect_rotation"]["active"] is False


async def test_a_clock_rotation_with_a_saved_preset(hass, lamp, act, state):
    await act("save_clock_preset", targeted=False, name="Orange", color=[255, 120, 0])
    (preset,) = hass.states.get("sensor.clock_color_presets").attributes["clock_presets"]
    items = [{"name": f"custom:{preset['id']}"}, {"name": "White"},
             {"name": "Yellow", "color_mode": "custom", "color": [0, 0, 255]}]
    await act("start_effect_rotation", items=items, interval=600, kind="clock")
    seen = set()
    for _ in items:
        await until(lambda: lamp.sent("set_fx_effect"))
        seen.add(str(lamp.sent("set_fx_effect")[-1][3].get("color")))
        lamp.clear()
        await act("skip_effect_rotation")
    assert state()["mode"] == "Clock"
    assert len(seen) == 3


async def test_a_rotation_that_cannot_run_is_refused(lamp, act):
    for items, error in (
        (["Rainbow"], "rotation_too_few"), (["Rainbow", "Rainbow"], "rotation_too_few"),
        (["Rainbow", "No such effect"], "rotation_unknown_items"),
    ):
        with pytest.raises(ServiceValidationError) as refused:
            await act("start_effect_rotation", items=items)
        assert refused.value.translation_key == error


async def test_a_rotation_goes_on_after_a_reload(hass, lamp, act, state):
    await act("start_effect_rotation", items=list(NAMES), interval=600)
    await until(lambda: state()["effect_rotation"]["active"])
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    lamp.light = lamp.entry.runtime_data.light
    await settle(hass, lamp)
    await until(lambda: state()["effect_rotation"]["active"])
    assert [item["name"] for item in state()["effect_rotation"]["items"]] == list(NAMES)


async def test_turning_the_lamp_off_ends_the_rotation(lamp, act, state):
    await act("start_effect_rotation", items=list(NAMES), interval=600)
    await until(lambda: state()["effect_rotation"]["active"])
    await act("turn_off", domain="light")
    assert state()["effect_rotation"]["active"] is False


async def test_favourites_are_published_and_kept(hass, lamp, act, state):
    await act("set_favourites", kind="native", favourites=[
        {"name": "Rainbow"}, {"name": "Ocean Waves", "color_mode": "custom", "color": [255, 80, 20]}, {"name": "12"}])
    assert [(item["name"], item["color_mode"]) for item in state()["favourites"]["native"]] == [
        ("Rainbow", "normal"), ("Waves", "custom")]
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    lamp.light = lamp.entry.runtime_data.light
    assert len(state()["favourites"]["native"]) == 2


async def test_the_button_s_effects_are_written_to_the_lamp(lamp, act, state):
    lamp.clear()
    await act("set_button_effects", effects=["Ribbon", "Rainbow", "Clock: Yellow"])
    assert state()["button_effects"] == ["Ribbon", "Rainbow", "Clock: Yellow"]
    assert lamp.received
    lamp.refuse = {method: {"code": -1, "message": "invalid params"} for method in lamp.methods()}
    # Refused by the lamp: named on the cards, the list stays the lamp's.
    await act("set_button_effects", effects=["Rainbow"])
    assert state()["last_command_error"]["service"] == "set_button_effects"
    assert state()["button_effects"] == ["Ribbon", "Rainbow", "Clock: Yellow"]


async def test_music_flow_starts_and_ends(lamp, act, state):
    entity_id = f"select.{lamp.light.entity_id[6:]}_content_mode"
    await act("select_option", domain="select", entity_id=entity_id, option="Music Flow")
    assert state()["content_mode"] == "Music Flow"
    assert lamp.sent("set_ps")[-1][0] == "mic_music_mode"
    await act("select_option", domain="select", entity_id=entity_id, option="Matrix")
    assert state()["content_mode"] == "Matrix"
    assert lamp.frames()


async def test_a_save_state_brings_an_effect_back(lamp, act, state):
    await act("set_native_effect", effect="Waves")
    await act("save_state")
    await act("set_mode", mode="Solid Color")
    await act("restore_state")
    assert (state()["mode"], state()["native_effect"]) == ("Native Effect", "Waves")
    assert effect_ids(lamp)[-1] == ALL_NATIVE_EFFECTS["Waves"]["effect_id"]
