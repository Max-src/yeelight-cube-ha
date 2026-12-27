"""The display actions, called in Home Assistant on a simulated lamp: what
the lamp receives and what the light publishes."""
import asyncio
import base64
import io

import pytest
from homeassistant.exceptions import ServiceValidationError
from PIL import Image

from conftest import settle, until
from custom_components.yeelight_cube.const import DOMAIN

RED, GREEN, BLUE = (255, 0, 0), (0, 255, 0), (0, 0, 255)


def lit(frame):
    return [index for index, rgb in enumerate(frame) if rgb != (0, 0, 0)]


async def test_a_text_and_its_colors_are_drawn(lamp, act, state):
    await act("set_text_colors", text_colors=[RED, BLUE])
    await act("set_mode", mode="Letter Gradient")
    lamp.clear()
    await act("set_custom_text", text="AB")
    assert state()["custom_text"] == "AB"
    assert state()["mode"] == "Letter Gradient"
    assert lamp.shown() == {RED, BLUE}
    # An empty text is a blank one: nothing lit.
    await act("set_custom_text", text="")
    assert lamp.shown() == set()


async def test_colors_can_be_kept_as_a_palette(hass, lamp, act, state):
    await act("set_text_colors", text_colors=[RED, GREEN], save_as_palette=True)
    assert [tuple(color) for color in state()["text_colors"]] == [RED, GREEN]
    assert hass.states.get("sensor.color_palettes").state == "1 palettes"


async def test_solid_color_background_and_full_panel(lamp, act, state):
    await act("set_custom_text", text="A")
    await act("set_solid_color", rgb_color=[0, 255, 0])
    assert lamp.shown() == {GREEN}
    letter = lit(lamp.frames()[-1])
    await act("set_background_color", color=[0, 0, 255])
    assert lamp.shown() == {GREEN, BLUE}
    # The same letter, everything else in the background's color.
    assert [index for index, rgb in enumerate(lamp.frames()[-1]) if rgb == GREEN] == letter
    await act("set_background_color", color=[0, 0, 0])
    await act("set_full_panel", full_panel=True)
    assert state()["full_panel"] is True
    assert lit(lamp.frames()[-1]) == list(range(100))


async def test_a_gradient_follows_its_angle(lamp, act, state):
    await act("set_text_colors", text_colors=[RED, BLUE])
    await act("set_mode", mode="Angle Gradient", full_panel=True)
    await act("set_angle", angle=0)
    across = lamp.frames()[-1]
    assert (across[0], across[19]) == (RED, BLUE)
    await act("set_angle", angle=90)
    upwards = lamp.frames()[-1]
    # Now the rows differ, no longer the columns.
    assert len(set(upwards[:20])) == 1
    assert len({upwards[row * 20] for row in range(5)}) == 5
    assert state()["angle"] == 90


@pytest.mark.parametrize(("service", "field", "first", "second"), [
    ("set_alignment", "alignment", "left", "right"),
    ("set_font", "font", "basic", "fat"),
    ("set_orientation", "orientation", "normal", "flipped"),
])
async def test_a_text_setting_redraws_the_text(lamp, act, state, service, field, first, second):
    await act("set_custom_text", text="AB")
    await act(service, **{field: first})
    before = lamp.frames()[-1]
    await act(service, **{field: second})
    assert state()[field] == second
    assert lamp.frames()[-1] != before
    await act(service, **{field: first})
    assert lamp.frames()[-1] == before


async def test_a_long_text_scrolls_until_it_is_told_not_to(lamp, act, state):
    await act("set_custom_text", text="HELLO WORLD")
    assert state()["text_scrolls"] is True
    assert state()["text_columns"] == 20
    # Published with one of the scroll's next frames.
    await until(lambda: state()["text_scrolling"] is True)
    assert len({tuple(frame) for frame in lamp.frames()[-2:]}) == 2  # it moves
    await act("set_scroll_style", style="loop")
    assert state()["scroll_style"] == "loop"
    await act("set_scroll", enabled=False)
    await until(lambda: state()["text_scrolling"] is False)
    await act("set_scroll", enabled=True, interval=0.3)
    await until(lambda: state()["text_scrolling"] is True)
    assert state()["scroll_speed"] == 0.3
    await act("set_custom_text", text="HI")
    assert state()["text_scrolls"] is False
    await until(lambda: state()["text_scrolling"] is False)


async def test_brightness_is_the_lamp_s_own(hass, lamp, act, state):
    lamp.clear()
    await act("set_brightness", brightness=40)
    assert lamp.sent("set_bright")[-1] == [40]
    assert hass.states.get(lamp.light.entity_id).attributes["brightness"] == round(3 + 39 * 252 / 99)


async def test_an_image_is_drawn(lamp, act):
    picture = io.BytesIO()
    image = Image.new("RGB", (20, 5), GREEN)
    image.putpixel((0, 0), RED)  # top left: the last row of the frame
    image.save(picture, "PNG")
    await act("display_image", image_b64=base64.b64encode(picture.getvalue()).decode())
    frame = lamp.frames()[-1]
    assert frame[80] == RED
    assert set(frame) == {RED, GREEN}
    for bad in ("not base64!", base64.b64encode(b"no image").decode()):
        with pytest.raises(ServiceValidationError):
            await act("display_image", image_b64=bad)


async def test_preview_adjustments_change_what_is_drawn(lamp, act, state):
    await act("set_custom_text", text="A")
    await act("set_solid_color", rgb_color="#ff0000")
    await act("set_preview_adjustments", grayscale=100)
    assert state()["preview_grayscale"] == 100
    (gray,) = lamp.shown()
    assert len(set(gray)) == 1
    await act("set_preview_adjustments", grayscale=0, invert=100)
    assert lamp.frames()[-1] != []
    assert RED not in lamp.shown()


async def test_save_and_restore_the_display(lamp, act, state):
    with pytest.raises(ServiceValidationError) as nothing_saved:
        await act("restore_state")
    assert nothing_saved.value.translation_key == "no_saved_state"
    await act("set_custom_text", text="AB")
    await act("set_solid_color", rgb_color=[0, 0, 255])
    before = lamp.frames()[-1]
    await act("save_state")
    await act("apply_custom_pixels", pixels=[{"position": 0, "color": list(RED)}])
    assert state()["mode"] == "Custom Draw"
    assert lit(lamp.frames()[-1]) == [0]
    await act("restore_state")
    assert (state()["mode"], state()["custom_text"]) == ("Solid Color", "AB")
    assert lamp.frames()[-1] == before


async def test_force_refresh_and_test_display_draw_again(lamp, act):
    for service in ("force_refresh", "test_display"):
        lamp.clear()
        await act(service)
        assert "activate_fx_mode" in lamp.methods(), service
        assert lamp.frames(), service


async def test_the_text_previews_are_sent_as_an_event(hass, lamp, act):
    events = []
    hass.bus.async_listen("yeelight_cube_gradient_preview_response", events.append)
    await act("preview_gradient_modes")
    (event,) = events
    assert event.data["entity_id"] == lamp.light.entity_id


async def test_the_lamp_turns_off_and_on_again(hass, lamp, act):
    await act("turn_off", domain="light")
    assert hass.states.get(lamp.light.entity_id).state == "off"
    assert lamp.shown() == set()  # a black picture: the lamp stays powered
    lamp.clear()
    # A display change while off: kept, not drawn, with Auto turn on off.
    await act("turn_off", domain="switch", entity_id=f"switch.{lamp.light.entity_id[6:]}_auto_turn_on")
    await act("set_custom_text", text="B")
    assert not lamp.frames()
    await act("turn_on", domain="light", brightness=128, rgb_color=[0, 255, 0])
    assert hass.states.get(lamp.light.entity_id).state == "on"
    assert lamp.shown() == {GREEN}


async def test_a_lamp_held_for_its_calibration_ignores_the_rest(lamp, act, state):
    await act("set_calibration_lock", enabled=True)
    lamp.clear()
    await act("set_custom_text", text="NO")
    await act("set_brightness", brightness=10)
    assert not lamp.frames()
    assert [10] not in lamp.sent("set_bright")
    # The calibration's own commands pass.
    await act("set_brightness", brightness=20, bypass_lock=True)
    assert [20] in lamp.sent("set_bright")
    await act("set_calibration_lock", enabled=False)
    await act("set_custom_text", text="A")
    assert lamp.frames()


async def test_color_accuracy_and_calibration_redraw(lamp, act, state):
    await act("set_custom_text", text="A")
    await act("set_solid_color", rgb_color=[200, 200, 200])
    plain = lamp.shown()
    await act("set_color_accuracy", enabled=True)
    assert lamp.light.connection_diagnostics() is not None
    await act("set_color_calibration", gain_r=0.5, gain_g=1.0, gain_b=1.0)
    assert lamp.shown() != plain


@pytest.mark.parametrize(("service", "data", "attribute", "value"), [
    ("set_brightness", {"brightness": 20}, "brightness", 51),
    ("set_font", {"font": "fat"}, "font", "fat"),
    ("set_alignment", {"alignment": "right"}, "alignment", "right"),
    ("set_orientation", {"orientation": "flipped"}, "device_orientation", "left"),
    ("set_device_orientation", {"orientation": "left"}, "device_orientation", "left"),
    ("set_scroll_style", {"style": "loop"}, "scroll_style", "loop"),
    ("set_custom_text", {"text": "Hi"}, "custom_text", "Hi"),
    ("set_text_colors", {"text_colors": [[0, 0, 255]]}, "text_colors", [[0, 0, 255]]),
])
async def test_an_action_does_not_wait_for_the_lamp(hass, lamp, state, service, data, attribute, value):
    """Busy with something else (or slow to answer): the action returns, the
    new setting already published, and the lamp gets it afterwards."""
    light, free = lamp.light, asyncio.Event()
    busy = hass.async_create_background_task(light.async_run_exclusive(free.wait, "busy"), "busy")
    await asyncio.sleep(0)
    lamp.clear()
    await asyncio.wait_for(
        hass.services.async_call(DOMAIN, service, {**data, "entity_id": light.entity_id}, blocking=True), 1,
    )
    await asyncio.sleep(0)
    shown = state()[attribute]
    assert [list(color) for color in shown] == value if attribute == "text_colors" else shown == value
    assert not lamp.received
    free.set()
    await busy
    await settle(hass, lamp)
    assert lamp.received


async def test_actions_reach_the_lamp_in_the_order_they_were_called(hass, lamp, act, state):
    """Kept, changed, put back, without waiting in between (a script)."""
    await act("set_custom_text", text="A")
    for service, data in (
        ("save_state", {}), ("set_custom_text", {"text": "B"}), ("set_brightness", {"brightness": 90}), ("restore_state", {}),
    ):
        await hass.services.async_call(DOMAIN, service, {**data, "entity_id": lamp.light.entity_id}, blocking=True)
    await settle(hass, lamp)
    assert state()["custom_text"] == "A" and state()["brightness"] != 230
