"""Setting up, reloading, moving and removing a lamp, in Home Assistant on
simulated lamps."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.config_entries import SOURCE_DISCOVERY, ConfigEntryState
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from conftest import set_up, settle, until
from custom_components.yeelight_cube.const import CONF_DEVICE_ID, CONF_IP, CONF_MODEL, DOMAIN

OTHER = {"ip": "127.0.0.2", "device_id": "0x0000000000005678"}


async def test_a_lamp_is_set_up_and_draws_its_text(hass, lamp):
    assert lamp.entry.state is ConfigEntryState.LOADED
    assert hass.states.get(lamp.light.entity_id).state == "on"
    assert "activate_fx_mode" in lamp.methods()
    assert lamp.shown() == {(255, 0, 0)}
    # Named after the model when it has no name in the Yeelight app.
    assert lamp.light.entity_id == "light.yeelight_cube_lite_abcd"


async def test_a_lamp_named_in_the_app_keeps_its_name(hass, simulated):
    lamp = await simulated()
    lamp.capabilities["name"] = "Desk"
    await set_up(hass, lamp)
    assert lamp.light.entity_id == "light.desk_abcd"


async def test_the_cards_are_served_and_added_to_the_dashboards(hass, lamp, hass_client):
    urls = [item["url"] for item in hass.data["lovelace"].resources.async_items()]
    assert "/yeelight_cube/yeelight-cube-lamp-preview-card.js" in urls
    assert len(urls) == len(set(urls))
    client = await hass_client()
    for url in urls:
        answer = await client.get(url)
        assert (answer.status, answer.content_type) == (200, "text/javascript"), url
        assert "no-cache" in answer.headers["Cache-Control"]
    assert (await client.get("/yeelight_cube/no-such-card.js")).status == 404
    # Nothing outside the cards' folder.
    assert (await client.get("/yeelight_cube/..%2F__init__.py")).status in (400, 404)


async def test_an_older_resource_address_is_updated(hass, simulated):
    resources = hass.data["lovelace"].resources
    await resources.async_get_info()
    # (The storage collection's own form of an item: "res_type".)
    await resources.async_create_item(
        {"url": "/yeelight_cube/yeelight-cube-lamp-preview-card.js?v=1", "res_type": "module"})
    await set_up(hass, await simulated())
    urls = [item["url"] for item in resources.async_items()]
    assert urls.count("/yeelight_cube/yeelight-cube-lamp-preview-card.js") == 1
    assert not [url for url in urls if "?v=" in url]


async def test_the_cards_load_without_managed_resources(hass, simulated):
    # Dashboards in YAML: no list to add to, every page loads them instead.
    hass.data["lovelace"] = {"resources": None}
    loaded = []
    with patch("homeassistant.components.frontend.add_extra_js_url", lambda hass, url: loaded.append(url)):
        await set_up(hass, await simulated())
    assert "/yeelight_cube/yeelight-cube-lamp-preview-card.js" in loaded


async def test_a_lamp_that_does_not_answer_is_tried_again(hass, simulated):
    lamp = await simulated()
    await lamp.stop()
    with pytest.raises(AssertionError):
        await set_up(hass, lamp)
    assert lamp.entry.state is ConfigEntryState.SETUP_RETRY
    await lamp.start()
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert lamp.entry.state is ConfigEntryState.LOADED


async def test_a_lamp_that_moved_is_found_at_its_new_address(hass, simulated):
    lamp = await simulated(ip="127.0.0.2")
    lamp.entry = MockConfigEntry(
        domain=DOMAIN, unique_id="1234abcd", title="Yeelight Cube (127.0.0.9)",
        data={CONF_IP: "127.0.0.9", CONF_DEVICE_ID: "1234abcd", CONF_MODEL: "CubeLite"},
    )
    lamp.entry.add_to_hass(hass)
    await hass.config_entries.async_setup(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert lamp.entry.data[CONF_IP] == "127.0.0.2"
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert lamp.entry.state is ConfigEntryState.LOADED
    # Its automatic title follows; a name given by the user would not.
    assert lamp.entry.title == "Yeelight Cube (127.0.0.2)"


async def test_a_new_address_reloads_the_lamp_and_an_option_does_not(hass, lamp, simulated):
    before = lamp.light
    hass.config_entries.async_update_entry(lamp.entry, options={**lamp.entry.options, "auto_turn_on": False})
    await hass.async_block_till_done()
    assert lamp.entry.runtime_data.light is before
    moved = await simulated(ip="127.0.0.2")
    hass.config_entries.async_update_entry(lamp.entry, data={**lamp.entry.data, CONF_IP: moved.ip})
    await hass.async_block_till_done()
    lamp.light = lamp.entry.runtime_data.light
    assert lamp.light is not before
    await settle(hass, lamp)
    assert moved.frames()


async def test_the_settings_survive_a_reload(hass, lamp, act, state):
    await act("set_custom_text", text="KEPT")
    await act("set_alignment", alignment="left")
    await hass.config_entries.async_reload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    lamp.light = lamp.entry.runtime_data.light
    await settle(hass, lamp)
    assert (state()["custom_text"], state()["alignment"]) == ("KEPT", "left")


async def test_two_lamps_share_the_collections_sensors(hass, lamp, simulated):
    other = await simulated(**OTHER)
    await set_up(hass, other)
    assert hass.states.get("sensor.color_palettes").state == "0 palettes"
    # The lamp that brought them is removed: the other one keeps them.
    assert await hass.config_entries.async_unload(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.color_palettes").state == "0 palettes"
    assert hass.states.get(lamp.light.entity_id).state == "unavailable"


async def test_a_removed_lamp_leaves_nothing_stored(hass, lamp, act):
    await act("set_favourites", kind="native", favourites=[{"name": "Rainbow"}])
    stored = hass.data[DOMAIN]["favourites"]
    assert lamp.entry.entry_id in stored
    await hass.config_entries.async_remove(lamp.entry.entry_id)
    await hass.async_block_till_done()
    assert lamp.entry.entry_id not in stored
    assert not er.async_entries_for_config_entry(er.async_get(hass), lamp.entry.entry_id)
    assert not [issue for domain, issue in ir.async_get(hass).issues if domain == DOMAIN]


async def test_entities_of_an_early_version_get_todays_unique_ids(hass, simulated):
    lamp = await simulated()
    entry = MockConfigEntry(domain=DOMAIN, unique_id="1234abcd", data={CONF_IP: lamp.ip, CONF_MODEL: "CubeLite"})
    entry.add_to_hass(hass)
    registry = er.async_get(hass)
    old = registry.async_get_or_create("light", DOMAIN, "yeelight_cube_127_0_0_1", suggested_object_id="my_lamp",
                                       config_entry=entry)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert registry.async_get(old.entity_id).unique_id == f"yeelight_cube_{entry.entry_id}"
    assert hass.states.get("light.my_lamp").state == "on"
    # Added by hand: its hardware id is read and kept.
    assert entry.data[CONF_DEVICE_ID] == lamp.capabilities["id"]


async def test_a_lamp_s_error_fails_its_setup_and_a_lost_one_is_retried(hass, simulated):
    for error, expected in ((ValueError("a bug"), ConfigEntryState.SETUP_ERROR), (OSError("lost"), ConfigEntryState.SETUP_RETRY)):
        lamp = await simulated()
        with patch("custom_components.yeelight_cube.light._async_create_light", AsyncMock(side_effect=error)):
            with pytest.raises(AssertionError):
                await set_up(hass, lamp)
        assert lamp.entry.state is expected
        await hass.config_entries.async_remove(lamp.entry.entry_id)
        await lamp.stop()


async def test_the_network_scan_offers_the_lamps_not_set_up(hass, lamp, simulated):
    await simulated(**OTHER)
    await simulated(ip="127.0.0.3", model="color1", device_id="0x9")  # not a Cube
    async_fire_time_changed(hass, dt_util.utcnow() + dt_util.dt.timedelta(minutes=11))
    await hass.async_block_till_done(wait_background_tasks=True)
    flows = hass.config_entries.flow.async_progress_by_handler(DOMAIN)
    assert [(flow["context"]["source"], flow["context"]["unique_id"]) for flow in flows] == [(SOURCE_DISCOVERY, "5678")]


async def test_a_lamp_set_up_here_is_not_offered_by_the_yeelight_integration(hass, lamp):
    def flow(number, source, unique_id, host):
        return {"flow_id": str(number), "context": {
            "source": source, "unique_id": unique_id, "title_placeholders": {"host": host}}}

    flows = [
        flow(1, "ssdp", lamp.capabilities["id"], lamp.ip), flow(2, "dhcp", None, lamp.ip),
        flow(3, "user", lamp.capabilities["id"], lamp.ip), flow(4, "ssdp", "0x77", "127.0.0.8"),
    ]
    aborted = []
    manager = hass.config_entries.flow
    from custom_components.yeelight_cube import _async_dismiss_yeelight_discoveries

    with patch.object(manager, "async_progress_by_handler", lambda *args: flows), \
            patch.object(manager, "async_abort", aborted.append):
        await _async_dismiss_yeelight_discoveries(hass)
    assert aborted == ["1", "2"]


async def test_a_lamp_that_goes_away_is_unavailable_until_it_is_back(hass, lamp, act):
    await lamp.stop()
    for brightness, text in ((10, "A"), (20, "B"), (30, "C")):
        await act("set_brightness", brightness=brightness)  # a command it answers
        await act("set_custom_text", text=text)
    await until(lambda: hass.states.get(lamp.light.entity_id).state == "unavailable", timeout=15)
    await lamp.start()
    lamp.clear()
    # Its health check finds it and draws what was asked meanwhile.
    await until(lambda: lamp.frames() and hass.states.get(lamp.light.entity_id).state == "on", timeout=40)
    assert hass.states.get(lamp.light.entity_id).attributes["custom_text"] == "C"


async def test_the_discovery_actions(hass, lamp):
    events = {}
    for name in ("detection_test_result", "cube_discovery_created", "yeelight_discovery_ignored", "yeelight_device_ignored"):
        hass.bus.async_listen(f"{DOMAIN}_{name}", lambda event, name=name: events.setdefault(name, event.data))

    async def call(service, **data):
        await hass.services.async_call(DOMAIN, service, data, blocking=True)
        await hass.async_block_till_done()

    await call("test_device_detection", device_model="cubelite")
    assert events["detection_test_result"]["would_be_detected"] is True
    await call("create_cube_discovery", ip_address="192.0.2.7", device_name="Shelf")
    assert events["cube_discovery_created"]["success"] is True
    (flow,) = hass.config_entries.flow.async_progress_by_handler(DOMAIN)
    assert flow["context"]["unique_id"] == "192.0.2.7"
    await call("ignore_yeelight_discovery", ip_address="192.0.2.7")
    assert events["yeelight_discovery_ignored"]["success"] is True
    from homeassistant.exceptions import HomeAssistantError

    for service, ip in (("create_cube_discovery", "nowhere"), ("create_cube_discovery", lamp.ip),
                        ("ignore_specific_yeelight", "192.0.2.7")):
        with pytest.raises(HomeAssistantError):
            await call(service, ip_address=ip)
    # A device the Yeelight integration found there: ignored in it.
    found = [{"flow_id": "1", "context": {"unique_id": "0x7", "title_placeholders": {"host": "192.0.2.7"}}}]
    manager = hass.config_entries.flow
    with patch.object(manager, "async_progress_by_handler", lambda *args: found), \
            patch.object(manager, "async_init", AsyncMock(return_value=SimpleNamespace())) as ignored:
        events.pop("yeelight_device_ignored")
        await call("ignore_specific_yeelight", ip_address="192.0.2.7")
    assert ignored.await_args.kwargs["context"] == {"source": "ignore"}
    assert events["yeelight_device_ignored"]["success"] is True
