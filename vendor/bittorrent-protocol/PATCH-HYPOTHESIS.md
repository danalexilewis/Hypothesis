# Hypothesis patch

Based on the npm release `bittorrent-protocol@5.0.9` (MIT; see LICENSE),
upstream tarball integrity `sha512-GIRHD1W9tFIkLbJP6OYZs6sWFJbfxaRnx4FYX1hvig/9+Ui691ZvJcQ+y6oSUmV7fh7/ehKT1lICh1/UEYsAcw==`.

The local change limits declared peer frames to 1 MiB, processes input in
64 KiB slices, and bounds data waiting for asynchronous handshake parsing.
It rejects unsigned lengths above the limit, including those with the high bit
set. This does not screen torrent content or make downloading safe.

To update, review the upstream diff against this change, run the torrent tests,
repack with `npm pack ./vendor/bittorrent-protocol --pack-destination vendor`,
reinstall the tarball, and verify production standalone tracing. Both the
source and its tarball are committed so the package manager installs a real
copy rather than a symlink outside `node_modules`.
