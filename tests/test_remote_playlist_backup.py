"""A lamp's own button playlist kept when its entry is deleted with Right as
Remote on, and taken back by the lamp's next entry (remote_playlist_backup)."""
import unittest
from types import SimpleNamespace

from tests.ha_stubs import import_pure_module

BACKUP = import_pure_module("remote_playlist_backup")
CONST = import_pure_module("const")


def entry(mac=None, device_id=None, saved=None):
    data = {}
    if mac:
        data[CONST.CONF_MATTER_MAC] = mac
    if device_id:
        data[CONST.CONF_DEVICE_ID] = device_id
    options = {CONST.CONF_REMOTE_SAVED_PLAYLIST: saved} if saved else {}
    return SimpleNamespace(data=data, options=options)


class RemotePlaylistBackupTests(unittest.TestCase):
    def test_kept_on_deletion_and_taken_back_by_the_same_lamp(self):
        data = {}
        playlist = [[3, 0], [47, 0]]
        self.assertTrue(BACKUP.keep(data, entry("CC:BA:97:44:38:98", "0x00001a2b", playlist)))
        # Another lamp finds nothing.
        self.assertIsNone(BACKUP.take(data, entry("aa:bb:cc:dd:ee:ff")))
        # The same lamp, added again by its MAC (Matter) or its hardware id.
        self.assertEqual(playlist, BACKUP.take(data, entry(device_id="1a2b")))
        # Taken once.
        self.assertIsNone(BACKUP.take(data, entry("cc:ba:97:44:38:98")))
        self.assertEqual([], data[BACKUP.KEY])

    def test_nothing_kept_without_a_saved_playlist_or_an_identity(self):
        data = {}
        self.assertFalse(BACKUP.keep(data, entry("cc:ba:97:44:38:98")))
        self.assertFalse(BACKUP.keep(data, entry(saved=[[3, 0]])))
        self.assertNotIn(BACKUP.KEY, data)

    def test_a_later_deletion_replaces_the_lamp_s_earlier_backup(self):
        data = {}
        BACKUP.keep(data, entry("cc:ba:97:44:38:98", saved=[[3, 0]]))
        BACKUP.keep(data, entry("aa:bb:cc:dd:ee:ff", saved=[[5, 0]]))
        BACKUP.keep(data, entry("cc:ba:97:44:38:98", saved=[[47, 0]]))
        self.assertEqual(2, len(data[BACKUP.KEY]))
        self.assertEqual([[47, 0]], BACKUP.take(data, entry("cc:ba:97:44:38:98")))
        self.assertEqual([[5, 0]], BACKUP.take(data, entry("aa:bb:cc:dd:ee:ff")))


if __name__ == "__main__":
    unittest.main()
