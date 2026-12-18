"""Discovery support for Yeelight Cube Lite and Cube Matrix lamps."""
import logging
import re
from .device_profile import is_cube_model

_LOGGER = logging.getLogger(__name__)

# Regex to parse a miio zeroconf service name:
#   yeelink-light-<model>-<id>._miio._udp.local.
_SERVICE_NAME_RE = re.compile(
    r"^(?P<brand>yeelink)-(?P<type>\w+)-(?P<model>[\w]+)-(?P<devid>0x[0-9a-fA-F]+)"
)


def parse_service_name(name: str) -> dict:
    """Extract brand, type, model, and device ID from a miio service name."""
    m = _SERVICE_NAME_RE.match(name)
    if m:
        return m.groupdict()
    return {}


def normalize_device_id(device_id) -> str:
    """Normalize a hardware device id for comparison across sources.

    SSDP capabilities report ids like ``0x0000000012345678`` while zeroconf
    properties may carry them without the prefix or leading zeros.
    """
    did = str(device_id or "").strip().lower()
    if did.startswith("0x"):
        did = did[2:]
    return did.lstrip("0")


def is_cube_device(device_model: str, device_name: str, device_id: str = "") -> bool:
    """Whether a discovered device is a lamp this integration drives, by its
    model, or by its name when that carries the model (an mDNS service name
    yeelink-light-clt6pro-0x...): the same check as the SSDP scan
    (device_profile.is_cube_model). ``device_id`` is accepted for the
    test_device_detection action's field; an id tells no model."""
    is_cube = is_cube_model(device_model) or is_cube_model(device_name)
    _LOGGER.debug(
        "Device %s a Cube - Model: '%s', Name: '%s', ID: '%s'",
        "is" if is_cube else "is NOT", device_model, device_name, device_id,
    )
    return is_cube
