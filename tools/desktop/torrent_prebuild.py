"""Install pinned upstream N-API binaries for the exported desktop target."""
import json
import struct
import tarfile
from pathlib import Path

# SHA-256 digests published with the v0.32.3 upstream GitHub release assets.
# N-API v8 is supported by Electron 45's Node runtime.
VERSION = "0.32.3"
PREBUILDS = {
    "darwin-arm64": "69fbffdacb9abda2a76809693443328b6aad71af25947e0733913340365f4da8",
    "linux-x64": "4092afc9cd594a3326eb1bd823da452b227b742ea8222689b2cea6f7344cf67a",
    "win32-x64": "3bfacc4125b296197fe9e22ebd9a52f05321c50aca9d80b92897507f898c12c3",
}
MEMBER = "build/Release/node_datachannel.node"
MAX_ADDON_BYTES = 32 * 1024 * 1024


def verify_architecture(data, target):
    """Reject host binaries or wrong-architecture release artifacts before packaging."""
    if target == "darwin-arm64":
        valid = len(data) >= 8 and data[:4] == b"\xcf\xfa\xed\xfe" and struct.unpack_from("<I", data, 4)[0] == 0x0100000C
    elif target == "linux-x64":
        valid = len(data) >= 20 and data[:6] == b"\x7fELF\x02\x01" and struct.unpack_from("<H", data, 18)[0] == 62
    elif target == "win32-x64":
        valid = len(data) >= 64 and data[:2] == b"MZ"
        if valid:
            offset = struct.unpack_from("<I", data, 60)[0]
            valid = offset + 6 <= len(data) and data[offset:offset + 4] == b"PE\x00\x00" and struct.unpack_from("<H", data, offset + 4)[0] == 0x8664
    else:
        raise ValueError(f"No pinned torrent prebuild for {target}")
    if not valid:
        raise ValueError(f"Torrent prebuild is not a {target} binary")


def install_torrent_prebuild(app, target, download):
    """Replace the traced host addon; download() must verify the supplied digest."""
    if target not in PREBUILDS:
        raise ValueError(f"No pinned torrent prebuild for {target}")
    module = Path(app) / "node_modules/node-datachannel"
    manifest = json.loads((module / "package.json").read_text())
    if manifest.get("version") != VERSION:
        raise ValueError(f"node-datachannel version must be {VERSION}; update and verify prebuild pins")
    name = f"node-datachannel-v{VERSION}-napi-v8-{target}.tar.gz"
    archive = download(name, f"https://github.com/murat-dogan/node-datachannel/releases/download/v{VERSION}/{name}", PREBUILDS[target])
    with tarfile.open(archive, "r:gz") as package:
        members = package.getmembers()
        if len(members) != 1 or members[0].name != MEMBER or not members[0].isfile() or members[0].size > MAX_ADDON_BYTES:
            raise ValueError("Unexpected node-datachannel archive contents")
        source = package.extractfile(members[0])
        if source is None:
            raise ValueError("Missing node-datachannel binary")
        data = source.read(MAX_ADDON_BYTES + 1)
    if len(data) != members[0].size or len(data) > MAX_ADDON_BYTES:
        raise ValueError("Invalid node-datachannel binary size")
    verify_architecture(data, target)
    destination = module / MEMBER
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(data)
