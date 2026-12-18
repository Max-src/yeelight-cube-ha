"""The Estimated energy sensor (sensor.py) inside Home Assistant: it
counts every power change the light tells, and writes its total only on
its one-minute tick (a streamed picture changes the power every frame)."""
from types import SimpleNamespace
from unittest.mock import patch

from custom_components.yeelight_cube import sensor as sensor_module
from custom_components.yeelight_cube.sensor import YeelightCubeEnergySensor


def _light():
    listeners = {}

    def add_listener(topic, listener):
        listeners.setdefault(topic, []).append(listener)
        return lambda: listeners[topic].remove(listener)

    return SimpleNamespace(
        unique_id="yeelight_cube_entry", estimated_power=0.0,
        add_listener=add_listener, listeners=listeners,
    )


async def test_power_changes_are_counted_and_written_on_the_tick(hass):
    light = _light()
    sensor = YeelightCubeEnergySensor(light)
    sensor.hass = hass
    sensor.entity_id = "sensor.cube_estimated_energy"
    written = []
    sensor.async_write_ha_state = lambda: written.append(sensor.native_value)
    now = [1000.0]
    with patch.object(sensor_module, "time", SimpleNamespace(monotonic=lambda: now[0])):
        await sensor.async_added_to_hass()
        told = light.listeners["energy"][0]
        # 3.6 kW for 1 s then 0 W: 1 Wh, counted but not written yet.
        told(3600.0)
        now[0] += 1
        for _ in range(5):
            told(0.0)
        assert written == []
        light.estimated_power = 0.0
        sensor._tick()
    assert written == [0.001]
    await sensor.async_will_remove_from_hass()
