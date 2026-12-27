"""Tests run inside Home Assistant (pytest-homeassistant-custom-component):
the config flow through Home Assistant's own flow manager, and the whole
integration set up on a simulated lamp (the ``lamp`` fixture).

    bash scripts/ha-tests.sh

(The other tests, in tests/, load the integration's code without Home
Assistant and run with unittest.)"""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.components.lovelace.resources import ResourceStorageCollection
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_socket import socket_allow_hosts

from custom_components.yeelight_cube.const import CONF_DEVICE_ID, CONF_IP, CONF_MODEL, DOMAIN
from simulated_lamp import SimulatedLamp

pytest_plugins = "pytest_homeassistant_custom_component"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Let Home Assistant load custom_components/yeelight_cube."""
    yield


@pytest.fixture(autouse=True)
def no_network_discovery(mock_async_zeroconf):
    """The integration depends on zeroconf (manifest.json): Home Assistant
    sets it up first, here without opening a socket."""
    yield


@pytest.fixture(autouse=True)
def no_integration_setup(request):
    """A flow's entry is added without setting the lamp up (no network, no
    frontend): only the flow is under test. Not in the tests that use the
    simulated lamp."""
    if "simulated" in request.fixturenames:
        yield
        return
    with patch(
        "custom_components.yeelight_cube.async_setup", new=AsyncMock(return_value=True)
    ), patch(
        "custom_components.yeelight_cube.async_setup_entry", new=AsyncMock(return_value=True)
    ):
        yield


@pytest.fixture
async def simulated(hass, socket_enabled):
    """``simulated(...)`` starts a SimulatedLamp and returns it: its
    capabilities are what the discovery (SSDP) finds on the network."""
    # This computer's own addresses only (127.0.0.1 alone by default).
    socket_allow_hosts([f"127.0.0.{number}" for number in range(1, 10)], allow_unix_socket=True)
    lamps = []
    # The dashboards' resources, where the cards are added.
    config = SimpleNamespace(async_load=AsyncMock(return_value={}), async_save=AsyncMock())
    hass.data["lovelace"] = SimpleNamespace(resources=ResourceStorageCollection(hass, config))

    async def start(**kwargs):
        lamp = SimulatedLamp(**kwargs)
        await lamp.start()
        lamps.append(lamp)
        return lamp

    def capabilities(bulb, *args, **kwargs):
        return next((dict(lamp.capabilities) for lamp in lamps if lamp.ip == bulb._ip), None)

    def discover(*args, **kwargs):
        return [{"ip": lamp.ip, "port": 55443, "capabilities": dict(lamp.capabilities)} for lamp in lamps]

    with patch("yeelight.Bulb.get_capabilities", capabilities), patch("yeelight.discover_bulbs", discover):
        yield start
        for entry in hass.config_entries.async_loaded_entries(DOMAIN):
            await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
        for lamp in lamps:
            await lamp.stop()


@pytest.fixture
async def lamp(hass, simulated):
    """The integration set up on one simulated Cube Lite: the lamp, with its
    config entry (``lamp.entry``) and light entity (``lamp.light``)."""
    lamp = await simulated()
    await set_up(hass, lamp)
    return lamp


async def set_up(hass, lamp, **options):
    """Set the integration up on ``lamp``, as after adding it by hand."""
    lamp.entry = MockConfigEntry(
        domain=DOMAIN, unique_id=lamp.capabilities["id"], title=f"Yeelight Cube ({lamp.ip})",
        data={CONF_IP: lamp.ip, CONF_DEVICE_ID: lamp.capabilities["id"], CONF_MODEL: lamp.capabilities["model"]},
        options={"mount_profile": 2, "mount_profile_source": "user", **options},
    )
    lamp.entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(lamp.entry.entry_id)
    lamp.light = lamp.entry.runtime_data.light
    await settle(hass, lamp)


async def until(condition, timeout=5.0):
    """Wait until ``condition()`` holds, for what the light does on its own
    timers (a scroll, a rotation, a retry)."""
    end = asyncio.get_running_loop().time() + timeout
    while not condition():
        assert asyncio.get_running_loop().time() < end, "it never happened"
        await asyncio.sleep(0.02)


async def settle(hass, lamp):
    """Wait for what an action started: Home Assistant's tasks and the
    light's own (a redraw in the background), not its lasting ones."""
    await hass.async_block_till_done()
    lasting = ("rotation", "stream", "health", "retry")
    if tasks := [task for task in lamp.light._background_tasks if not any(name in task.get_name() for name in lasting)]:
        await asyncio.wait(tasks, timeout=15)  # over TCP: a command a second
    await hass.async_block_till_done()
    # A frame is never answered: sent, it may still wait to be read by the
    # simulated lamp (which runs in this same loop).
    for _ in range(20):
        await asyncio.sleep(0)


@pytest.fixture
def act(hass, lamp):
    """``act("set_mode", mode=...)``: one of the integration's actions on the
    simulated lamp, waiting until it is done; ``response=True`` returns its
    answer. ``state()`` is then the light's attributes."""
    async def call(service, *, response=False, targeted=True, domain=DOMAIN, entity_id=None, **data):
        if targeted:
            data["entity_id"] = entity_id or lamp.light.entity_id
        answer = await hass.services.async_call(domain, service, data, blocking=True, return_response=response)
        await settle(hass, lamp)
        return answer

    return call


@pytest.fixture
def state(hass, lamp):
    return lambda: hass.states.get(lamp.light.entity_id).attributes


@pytest.fixture
def lamp_answers():
    """The reachability probe: answers by default, `.side_effect = OSError()`
    for a lamp that does not."""
    with patch("custom_components.yeelight_cube.config_flow.check_tcp", new=AsyncMock()) as probe:
        yield probe


@pytest.fixture(autouse=True)
def cube_matrix_layout():
    """The model probe (get_prop, which only a Cube Matrix answers): no
    answer by default, so the lamp is a Cube Lite; return a layout for a
    Cube Matrix."""
    patcher = patch(
        "custom_components.yeelight_cube.config_flow._cube_matrix_layout", new=AsyncMock(return_value=None)
    )
    probe = patcher.start()
    probe.original = patcher.temp_original  # the real probe, for its own test
    yield probe
    patcher.stop()
