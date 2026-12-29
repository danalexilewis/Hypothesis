import hashlib
import io
import json
from pathlib import Path
import struct
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import export as desktop_export

from torrent_prebuild import MEMBER, PREBUILDS, VERSION, install_torrent_prebuild, verify_architecture


def binary(target):
    data = bytearray(128)
    if target == 'darwin-arm64':
        data[:4] = b'\xcf\xfa\xed\xfe'
        struct.pack_into('<I', data, 4, 0x0100000c)
    elif target == 'linux-x64':
        data[:6] = b'\x7fELF\x02\x01'
        struct.pack_into('<H', data, 18, 62)
    elif target == 'win32-x64':
        data[:2] = b'MZ'
        struct.pack_into('<I', data, 60, 80)
        data[80:84] = b'PE\x00\x00'
        struct.pack_into('<H', data, 84, 0x8664)
    return bytes(data)


class TorrentPrebuildTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.module = self.root / 'app/node_modules/node-datachannel'
        self.module.mkdir(parents=True)
        (self.module / 'package.json').write_text(json.dumps({'version': VERSION}))
        self.app = self.root / 'app'

    def tearDown(self):
        self.tmp.cleanup()

    def archive(self, data, member=MEMBER):
        result = self.root / 'prebuild.tar.gz'
        with tarfile.open(result, 'w:gz') as output:
            info = tarfile.TarInfo(member)
            info.size = len(data)
            output.addfile(info, io.BytesIO(data))
        return result

    def test_all_targets_replace_host_binary_and_use_versioned_pins(self):
        for target, digest in PREBUILDS.items():
            with self.subTest(target=target):
                payload = binary(target)
                archive = self.archive(payload)
                def download(name, url, expected):
                    self.assertEqual(expected, digest)
                    self.assertIn('v0.32.3-napi-v8-' + target, name)
                    self.assertIn(name, url)
                    return archive
                install_torrent_prebuild(self.app, target, download)
                self.assertEqual((self.module / MEMBER).read_bytes(), payload)

    def test_wrong_target_and_archive_path_are_rejected_without_replacing(self):
        destination = self.module / MEMBER
        destination.parent.mkdir(parents=True)
        destination.write_bytes(b'original')
        archive = self.archive(binary('darwin-arm64'))
        with self.assertRaisesRegex(ValueError, 'not a linux-x64'):
            install_torrent_prebuild(self.app, 'linux-x64', lambda *args: archive)
        self.assertEqual(destination.read_bytes(), b'original')
        archive = self.archive(binary('linux-x64'), '../outside')
        with self.assertRaisesRegex(ValueError, 'archive contents'):
            install_torrent_prebuild(self.app, 'linux-x64', lambda *args: archive)
        self.assertEqual(destination.read_bytes(), b'original')

    def test_changed_version_and_unsupported_target_fail_closed(self):
        (self.module / 'package.json').write_text('{"version":"9.9.9"}')
        with self.assertRaisesRegex(ValueError, 'version must be'):
            install_torrent_prebuild(self.app, 'linux-x64', lambda *args: None)
        with self.assertRaisesRegex(ValueError, 'No pinned'):
            install_torrent_prebuild(self.app, 'win32-arm64', lambda *args: None)

    def test_download_rejects_and_removes_a_corrupt_cached_archive(self):
        bad = self.root / 'cached.tar.gz'
        bad.write_bytes(b'not the official artifact')
        with patch.object(desktop_export, 'CACHE', self.root):
            with self.assertRaisesRegex(ValueError, 'Checksum mismatch'):
                desktop_export.download('cached.tar.gz', 'https://example.invalid/file', PREBUILDS['linux-x64'])
        self.assertFalse(bad.exists())

    def test_rejects_wrong_cpu(self):
        value = bytearray(binary('linux-x64'))
        struct.pack_into('<H', value, 18, 183)
        with self.assertRaisesRegex(ValueError, 'not a linux-x64'):
            verify_architecture(bytes(value), 'linux-x64')


if __name__ == '__main__':
    unittest.main()
