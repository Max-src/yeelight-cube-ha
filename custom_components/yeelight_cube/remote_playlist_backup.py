"""A lamp's own button playlist, kept after its entry is deleted.

Right as Remote saves the lamp's playlist in its entry's options and makes
every slot black. Deleting the lamp's entry while it is on would lose that
playlist for good (the lamp keeps playing black slots). Instead the entry's
removal keeps it in the integration's storage, by the lamp's Matter MAC and
hardware id; when the same lamp is added again, its new entry takes it back
and, with Right as Remote off, writes it back to the lamp
(light_matter_remote.sync_remote_playlist).

No Home Assistant import: ``data`` is the integration's hass.data dict.
"""
from __future__ import annotations

from .const import CONF_DEVICE_ID, CONF_MATTER_MAC, CONF_REMOTE_SAVED_PLAYLIST
from .discovery import normalize_device_id

# The storage key (storage.storage_data): a list of {"keys", "playlist"}.
KEY = "remote_playlists"


def lamp_keys(entry) -> list[str]:
    """The keys a lamp is known by across entries: its Matter MAC and its
    hardware id (an entry may have either or both)."""
    keys = []
    mac = str(entry.data.get(CONF_MATTER_MAC) or "").replace(":", "").lower()
    if mac:
        keys.append(f"mac:{mac}")
    device_id = normalize_device_id(entry.data.get(CONF_DEVICE_ID))
    if device_id:
        keys.append(f"id:{device_id}")
    return keys


def _records(data: dict) -> list:
    records = data.get(KEY)
    return records if isinstance(records, list) else []


def keep(data: dict, entry) -> bool:
    """The entry is being deleted: its saved playlist (black slots on the
    lamp) is kept for the lamp's next entry, replacing one kept for the same
    lamp before. Whether one was kept."""
    saved = entry.options.get(CONF_REMOTE_SAVED_PLAYLIST)
    keys = lamp_keys(entry)
    if not saved or not keys:
        return False
    records = [
        record for record in _records(data)
        if not set(record.get("keys") or ()) & set(keys)
    ]
    records.append({"keys": keys, "playlist": [list(slot) for slot in saved]})
    data[KEY] = records
    return True


def take(data: dict, entry) -> list | None:
    """The playlist kept for this lamp when an earlier entry of it was
    deleted, removed from the storage (None when there is none)."""
    keys = set(lamp_keys(entry))
    if not keys:
        return None
    for index, record in enumerate(_records(data)):
        if set(record.get("keys") or ()) & keys and record.get("playlist"):
            del data[KEY][index]
            return [list(slot) for slot in record["playlist"]]
    return None
