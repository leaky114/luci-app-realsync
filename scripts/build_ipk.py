#!/usr/bin/env python3
"""Build an OpenWrt .ipk package for luci-app-realsync without the SDK.

The package is architecture independent (shell, ucode, JavaScript and Lua
translation data), so an ar archive with control.tar.gz and data.tar.gz is
sufficient for opkg on OpenWrt 24.10.
"""

import argparse
import gzip
import hashlib
import io
import tarfile
from pathlib import Path

from build_lmo import compile_lmo, parse_po

PACKAGE = 'luci-app-realsync'
VERSION = '1.0.10'
RELEASE = '1'
DEPENDS = 'luci-base, rpcd-mod-ucode, ucode-mod-fs, ucode-mod-uci, rsync, inotifywait, flock'
DESCRIPTION = (
    'Multi-task rsync synchronization for OpenWrt 24.10 with interval, '
    'daily, weekly and real-time inotify schedules, a modern LuCI interface, '
    'live status and logs.'
)

EXECUTABLES = {
    'etc/init.d/realsync',
    'etc/uci-defaults/95-luci-app-realsync',
    'usr/sbin/realsync-worker',
}


def tar_bytes(entries):
    """Create a deterministic gzip-compressed tar archive.

    entries is a list of (name, bytes, mode) tuples.
    """
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.GNU_FORMAT) as tar:
        for name, data, mode in entries:
            info = tarfile.TarInfo(name.rstrip('/') if name.endswith('/') else name)
            info.mode = mode
            info.uid = 0
            info.gid = 0
            info.uname = 'root'
            info.gname = 'root'
            info.mtime = 1700000000
            if name.endswith('/'):
                info.type = tarfile.DIRTYPE
                info.size = 0
                tar.addfile(info)
            else:
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
    return gzip.compress(raw.getvalue(), mtime=0)


def collect_root(root):
    entries = []
    for path in sorted(root.rglob('*')):
        rel = path.relative_to(root).as_posix()
        if path.is_dir():
            entries.append((f'./{rel}/', b'', 0o755))
            continue
        mode = 0o755 if rel in EXECUTABLES else 0o644
        if path.is_symlink():
            raise SystemExit(f'symlinks are not supported in this package: {rel}')
        entries.append((f'./{rel}', path.read_bytes(), mode))
    return entries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--output', type=Path, default=None)
    parser.add_argument('--version', default=VERSION)
    parser.add_argument('--release', default=RELEASE)
    args = parser.parse_args()

    source = args.source.resolve()
    root = source / 'root'
    if not root.is_dir():
        raise SystemExit(f'missing package root: {root}')

    outdir = source / 'dist'
    outdir.mkdir(exist_ok=True)
    output = args.output or outdir / f'{PACKAGE}_{args.version}-{args.release}_all.ipk'

    # Keep the installed translation catalog in sync with the PO source.
    po = source / 'po/zh_Hans/realsync.po'
    lmo = root / 'usr/lib/lua/luci/i18n/realsync.zh-cn.lmo'
    if po.exists():
        compile_lmo(parse_po(po), lmo)

    data_entries = collect_root(root)
    data_tar = tar_bytes(data_entries)
    installed_size = sum(len(data) for _, data, _ in data_entries) // 1024

    control = (
        f'Package: {PACKAGE}\n'
        f'Version: {args.version}-{args.release}\n'
        f'Depends: {DEPENDS}\n'
        f'Source: {PACKAGE}\n'
        f'Section: luci\n'
        f'Priority: optional\n'
        f'Architecture: all\n'
        f'Installed-Size: {installed_size}\n'
        f'Maintainer: Realsync contributors\n'
        f'Description: {DESCRIPTION}\n'
        ' Multi-task rsync synchronization with interval, daily, weekly and\n'
        ' real-time inotify schedules. Includes a modern LuCI interface for\n'
        ' task management, live status, logs and manual runs.\n'
    ).encode('utf-8')

    control_entries = [
        ('./control', control, 0o644),
        ('./conffiles', (source / 'conffiles').read_bytes(), 0o644),
        ('./postinst', (source / 'postinst').read_bytes(), 0o755),
        ('./prerm', (source / 'prerm').read_bytes(), 0o755),
    ]
    control_tar = tar_bytes(control_entries)

    # OpenWrt 24.10's opkg expects the .ipk itself to be a gzip-compressed
    # tar archive containing the three member files (older releases used ar).
    ipk = tar_bytes([
        ('./debian-binary', b'2.0\n', 0o644),
        ('./data.tar.gz', data_tar, 0o644),
        ('./control.tar.gz', control_tar, 0o644),
    ])

    output.write_bytes(ipk)
    digest = hashlib.sha256(ipk).hexdigest()
    (output.with_suffix(output.suffix + '.sha256')).write_text(
        f'{digest}  {output.name}\n', encoding='ascii')

    print(f'built {output}')
    print(f'size  {len(ipk)} bytes')
    print(f'sha256 {digest}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
