"""The lamp's controls (selects, numbers, switches, text, button) used in
Home Assistant on a simulated lamp: each one shows what it was set to, and
the lamp gets it."""
import pytest
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er

from custom_components.yeelight_cube.const import DOMAIN

RED, BLUE = (255, 0, 0), (0, 0, 255)


@pytest.fixture
def control(hass, lamp, act):
    """``await control(platform, unique suffix, value)`` uses one of the
    lamp's controls and returns its state; without a value: its state."""
    registry = er.async_get(hass)
    services = {
        "select": ("select_option", "option"), "number": ("set_value", "value"), "text": ("set_value", "value"),
    }

    async def use(platform, suffix, value=None):
        entity_id = next(
            entry.entity_id for entry in er.async_entries_for_config_entry(registry, lamp.entry.entry_id)
            if entry.domain == platform and entry.unique_id.endswith(f"_{suffix}")
        )
        if platform == "switch" and value is not None:
            await act("turn_on" if value else "turn_off", domain=platform, entity_id=entity_id)
        elif value is not None:
            service, field = services[platform]
            await act(service, domain=platform, entity_id=entity_id, **{field: value})
        return hass.states.get(entity_id).state

    return use


@pytest.mark.parametrize(("suffix", "option", "attribute", "value"), [
    ("alignment_select", "right", "alignment", "right"),
    ("font_select", "Fat", "font", "fat"),
    ("scroll_style", "Loop", "scroll_style", "loop"),
    ("clock_content_select", "Date", "clock_content", "date"),
    ("animation_layout", "As the Yeelight app", None, None),
    ("music_flow_effect", None, None, None),
])
async def test_a_setting_select(hass, lamp, control, state, suffix, option, attribute, value):
    entity = next(
        entry for entry in er.async_entries_for_config_entry(er.async_get(hass), lamp.entry.entry_id)
        if entry.domain == "select" and entry.unique_id.endswith(f"_{suffix}")
    )
    options = hass.states.get(entity.entity_id).attributes["options"]
    option = option if option in options else options[-1]
    assert await control("select", suffix, option) == option
    if attribute:
        assert state()[attribute] == value


async def test_the_lamp_keeps_what_it_does_when_powered(lamp, control):
    lamp.clear()
    assert await control("select", "power_on_state", "Always off") == "Always off"
    assert "set_ps" in lamp.methods()


async def test_the_content_and_display_modes(lamp, control, state):
    assert await control("select", "display_mode_select", "Letter Gradient") == "Letter Gradient"
    assert state()["mode"] == "Letter Gradient"
    lamp.clear()
    assert await control("select", "content_mode_select", "Clock") == "Clock"
    assert lamp.sent("set_fx_effect")[-1][0] == 40
    # The Matrix mode is kept for when it is shown again.
    assert await control("select", "display_mode_select") == "Letter Gradient"
    assert await control("select", "content_mode_select", "Native Effect") == "Native Effect"
    assert await control("select", "content_mode_select", "Matrix") == "Matrix"
    assert state()["mode"] == "Letter Gradient"


async def test_the_clock_and_effect_selects(lamp, control, state):
    # Chosen for later while the lamp shows something else, else at once.
    assert await control("select", "clock_style_select", "White") == "White"
    assert state()["clock_style"] == "White"
    assert state()["mode"] == "Solid Color"
    await control("select", "content_mode_select", "Clock")
    lamp.clear()
    assert await control("select", "clock_style_select", "Yellow") == "Yellow"
    assert lamp.sent("set_fx_effect")[-1][0] == 40
    await control("select", "content_mode_select", "Native Effect")
    # A former name is today's.
    assert await control("select", "native_effect", "Ocean Waves") == "Waves"
    assert state()["mode"] == "Native Effect"
    speed = await control("number", "native_effect_speed", 200)
    assert float(speed) == 200
    assert lamp.sent("update_fx_effect") or lamp.sent("set_fx_effect")[-1][3]["rate"] == 200
    with pytest.raises(ServiceValidationError):
        await control("select", "native_effect", "No such effect")


async def test_an_effect_s_direction_and_intensity(hass, lamp, control, state):
    from custom_components.yeelight_cube.effect_catalog import ALL_NATIVE_EFFECTS

    name, spec = next(
        (name, spec) for name, spec in ALL_NATIVE_EFFECTS.items()
        if len(spec.get("directions", ())) > 1 and not spec.get("animation") and not spec.get("hidden")
        and spec.get("effect_id", 1000) < 100
    )
    await control("select", "native_effect", name)
    direction = spec["directions"][-1]
    assert await control("select", "native_effect_direction", direction) == direction
    name = next(
        name for name, spec in ALL_NATIVE_EFFECTS.items()
        if spec.get("intensity") and not spec.get("hidden") and not spec.get("animation")
    )
    await control("select", "native_effect", name)
    assert float(await control("number", "native_effect_intensity", 77)) == 77


async def test_the_text_input_and_the_angle(lamp, control, state):
    assert await control("text", "display_text", "HEY") == "HEY"
    assert state()["custom_text"] == "HEY"
    assert float(await control("number", "gradient_angle", 45)) == 45
    assert state()["angle"] == 45


async def test_an_adjustment_and_the_power_limit_redraw(lamp, control, state):
    assert float(await control("number", "hue_shift", 120)) == 120
    assert state()["preview_hue_shift"] == 120
    assert RED not in lamp.shown()
    await control("number", "hue_shift", 0)
    assert lamp.shown() == {RED}
    # Limited to what the electronics draw on their own: black.
    await control("number", "power_limit", 0.4)
    assert lamp.shown() == set()
    await control("number", "power_limit", 7)
    assert lamp.shown() == {RED}


async def test_the_scroll_controls(lamp, control, state):
    assert await control("switch", "scroll_enabled", False) == "off"
    assert state()["scroll_enabled"] is False
    assert await control("switch", "scroll_enabled", True) == "on"
    assert float(await control("number", "scroll_speed", 0.35)) == 0.35
    assert float(await control("number", "stream_fps_limit", 4)) == 4


async def test_the_option_switches_are_kept_in_the_entry(hass, lamp, control):
    for option, default in (
        ("auto_turn_on", "on"), ("camera_follows_orientation", "off"), ("buttons_as_remote", "off"),
        ("restore_after_music_changes", "off"), ("buttons_wake_lamp", "on"), ("keep_streaming_when_off", "off"),
        ("skip_unchanged_frames", "off"),
    ):
        assert await control("switch", option) == default, option
        turned = default == "off"
        assert await control("switch", option, turned) == ("on" if turned else "off"), option
        assert lamp.entry.options[option] is turned, option


async def test_the_clock_switches_follow_the_clock(lamp, control, state):
    assert await control("switch", "clock_12_hour", True) == "on"
    assert await control("switch", "clock_colon_blink", False) == "off"
    assert await control("switch", "clock_show_date", True) == "on"
    assert await control("select", "clock_content_select") == "Time and date" or state()["clock_content"] == "time_date"
    # Date only: not "time and date".
    options = {"date": False, "time_date": True, "time": False}
    for content, shown in options.items():
        await lamp.light.async_set_native_clock_content(content)
        assert await control("switch", "clock_show_date") == ("on" if shown else "off")


async def test_palettes_and_pixel_arts_are_offered_and_applied(hass, lamp, act, control, state):
    assert await control("select", "palette_select") == "unknown"
    with pytest.raises(ServiceValidationError) as empty:
        await control("select", "palette_select", "No palettes available")
    assert empty.value.translation_key == "no_palettes"
    await act("set_palettes", targeted=False, palettes=[
        {"name": "Sea", "colors": [BLUE]}, {"name": "Fire", "colors": [RED, (255, 200, 0)]},
        {"name": "Sea again", "colors": [BLUE]},
    ])
    assert await control("select", "palette_select", "Sea again") == "Sea again"
    assert [tuple(color) for color in state()["text_colors"]] == [BLUE]
    # Colours that are no saved palette's: none shown.
    await act("set_text_colors", text_colors=[(1, 2, 3)])
    assert await control("select", "palette_select") == "unknown"
    await act("save_pixel_art", targeted=False, name="Dot", pixels=[{"position": 3, "color": list(RED)}])
    assert await control("select", "pixel_art_select", "Dot") == "Dot"
    assert lamp.frames()[-1][3] == RED
    await act("remove_pixel_art", targeted=False, idx=0, expected_name="Dot")
    assert await control("select", "pixel_art_select") == "unknown"


async def test_the_refresh_button_draws_again(lamp, act):
    lamp.clear()
    await act("press", domain="button", entity_id=f"button.{lamp.light.entity_id[6:]}_force_refresh")
    assert lamp.frames()


async def test_the_controls_are_all_registered_once(hass, lamp):
    entities = er.async_entries_for_config_entry(er.async_get(hass), lamp.entry.entry_id)
    assert len({entity.unique_id for entity in entities}) == len(entities)
    assert all(entity.platform == DOMAIN for entity in entities)
