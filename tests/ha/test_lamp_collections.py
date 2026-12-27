"""The saved palettes, pixel arts and clock presets, through their actions in
Home Assistant: what the sensors publish, and what a stale index is told."""
import pytest
from homeassistant.exceptions import ServiceValidationError

RED, GREEN, BLUE = [255, 0, 0], [0, 255, 0], [0, 0, 255]


@pytest.fixture
def shared(hass, act):
    """An action that targets no lamp."""
    async def call(service, **data):
        return await act(service, targeted=False, **data)

    return call


def palettes(hass):
    return [palette["name"] for palette in hass.states.get("sensor.color_palettes").attributes["palettes_v2"]]


def arts(hass):
    return [art["name"] for art in hass.states.get("sensor.saved_drawings").attributes["pixel_arts"]]


async def test_the_palettes(hass, lamp, act, shared, state):
    await act("save_palette", palette=[RED, GREEN], name="Sunset")
    await act("save_palette", palette=[RED, GREEN], name="Sunset")  # a double click
    await shared("add_palettes", palettes=[{"name": "Sea", "colors": [BLUE]}, {"colors": [GREEN]}])
    assert palettes(hass) == ["Sunset", "Sea", "Palette 3"]
    changed = hass.states.get("sensor.color_palettes").attributes["content_hash"]
    await shared("move_palette", from_idx=2, to_idx=0, expected_name="Palette 3")
    await shared("move_palette", from_idx=0, to_idx=0)
    await shared("rename_palette", idx=0, name="Grass")
    assert palettes(hass) == ["Grass", "Sunset", "Sea"]
    assert hass.states.get("sensor.color_palettes").attributes["content_hash"] != changed
    await act("load_palette", idx=2, expected_name="Sea")
    assert [list(color) for color in state()["text_colors"]] == [BLUE]
    assert lamp.shown() == {tuple(BLUE)}
    await shared("remove_palette", idx=0, expected_name="Grass")
    assert palettes(hass) == ["Sunset", "Sea"]
    for service, data, error in (
        ("remove_palette", {"idx": 9}, "palette_gone"),
        ("remove_palette", {"idx": 0, "expected_name": "Sea"}, "palette_list_changed"),
        ("move_palette", {"from_idx": 0, "to_idx": 9}, "palette_position"),
    ):
        with pytest.raises(ServiceValidationError) as refused:
            await shared(service, **data)
        assert refused.value.translation_key == error
    await shared("set_palettes", palettes=[])
    assert palettes(hass) == []


async def test_the_pixel_arts(hass, lamp, act, shared, state):
    pixels = [{"position": [0, 1], "color": RED}, {"position": 5, "color": GREEN}]
    await shared("save_pixel_art", pixels=pixels, name="Dots", orientation="vertical")
    await shared("save_pixel_art", pixels=pixels)
    await shared("update_pixel_arts", pixel_arts=[{"name": "Third", "pixels": pixels}])
    assert arts(hass) == ["Dots", "Pixel Art 2", "Third"]
    grouped = await act("get_pixel_art", targeted=False, response=True, idx=0, group_by_color=True)
    assert (grouped["name"], grouped["orientation"], grouped["width"]) == ("Dots", "vertical", 20)
    flat = await act("get_pixel_art", targeted=False, response=True, idx=0)
    assert [pixel["position"] for pixel in flat["pixels"]] == [0, 1, 5]
    await shared("move_pixel_art", from_idx=2, to_idx=0)
    await shared("rename_pixel_art", idx=0, name="First", expected_name="Third")
    assert arts(hass) == ["First", "Dots", "Pixel Art 2"]
    await act("apply_pixel_art", idx=1, expected_name="Dots")
    assert state()["mode"] == "Custom Draw"
    assert [index for index, rgb in enumerate(lamp.frames()[-1]) if rgb != (0, 0, 0)] == [0, 1, 5]
    await act("apply_pixel_art", name="Built-in: Horizontal 01")
    assert lamp.shown()
    await shared("remove_pixel_art", idx=0)
    assert arts(hass) == ["Dots", "Pixel Art 2"]
    await shared("update_pixel_arts", pixel_arts=[{"pixels": []}], replace=True)
    assert arts(hass) == ["Pixel Art 1"]
    for service, data, error in (
        ("apply_pixel_art", {}, "pixel_art_idx_or_name"),
        ("apply_pixel_art", {"name": "No such"}, "pixel_art_not_found"),
        ("apply_pixel_art", {"idx": 0}, "pixel_art_empty"),
        ("apply_custom_pixels", {"pixels": []}, "pixels_required"),
    ):
        with pytest.raises(ServiceValidationError) as refused:
            await act(service, **data)
        assert refused.value.translation_key == error


async def test_the_pixel_arts_over_the_websocket(hass, lamp, shared, hass_ws_client):
    await shared("save_pixel_art", pixels=[{"position": 0, "color": RED}], name="Dot")
    client = await hass_ws_client(hass)

    async def ask(number, **message):
        await client.send_json({"id": number, **message})
        return await client.receive_json()

    art = await ask(1, type="yeelight_cube/ws_get_pixel_art_v2", idx=0)
    assert art["result"]["name"] == "Dot"
    assert (await ask(2, type="yeelight_cube/ws_get_pixel_art_v2", idx=7))["error"]["code"] == "invalid_index"
    await shared("update_pixel_arts", pixel_arts=[{"pixels": []}])
    assert (await ask(3, type="yeelight_cube/ws_get_pixel_art_v2", idx=1))["error"]["code"] == "no_pixels"
    assert (await ask(4, type="yeelight_cube/builtin_pixel_arts"))["result"]["pixel_arts"]


async def test_the_clock_presets(hass, lamp, act, shared):
    await shared("save_clock_preset", name="Orange", color=[255, 120, 0])
    (preset,) = hass.states.get("sensor.clock_color_presets").attributes["clock_presets"]
    assert (preset["name"], list(preset["color"])) == ("Orange", [255, 120, 0])
    await shared("delete_clock_preset", preset_id=preset["id"])
    assert hass.states.get("sensor.clock_color_presets").state == "0"
