#!/usr/bin/env python3
"""Compile a Gettext .po file into the LuCI .lmo binary format.

This is a small, dependency-free reimplementation of LuCI's po2lmo tool.
It supports singular translations (msgid -> msgstr), which is all this
application needs.
"""

import argparse
import struct
import sys
from pathlib import Path


def sfh_hash(data: bytes) -> int:
    """Super Fast Hash, as used by LuCI's template_lmo.c."""
    if not data:
        return 0

    length = len(data)
    h = length
    rem = length & 3
    length >>= 2
    pos = 0

    def get16(off: int) -> int:
        return data[off] | (data[off + 1] << 8)

    for _ in range(length):
        h = (h + get16(pos)) & 0xFFFFFFFF
        tmp = ((get16(pos + 2) << 11) ^ h) & 0xFFFFFFFF
        h = ((h << 16) ^ tmp) & 0xFFFFFFFF
        pos += 4
        h = (h + (h >> 11)) & 0xFFFFFFFF

    if rem == 3:
        h = (h + get16(pos)) & 0xFFFFFFFF
        h ^= (h << 16) & 0xFFFFFFFF
        h ^= (data[pos + 2] << 18) & 0xFFFFFFFF
        h = (h + (h >> 11)) & 0xFFFFFFFF
    elif rem == 2:
        h = (h + get16(pos)) & 0xFFFFFFFF
        h ^= (h << 11) & 0xFFFFFFFF
        h = (h + (h >> 17)) & 0xFFFFFFFF
    elif rem == 1:
        h = (h + data[pos]) & 0xFFFFFFFF
        h ^= (h << 10) & 0xFFFFFFFF
        h = (h + (h >> 1)) & 0xFFFFFFFF

    h ^= (h << 3) & 0xFFFFFFFF
    h = (h + (h >> 5)) & 0xFFFFFFFF
    h ^= (h << 4) & 0xFFFFFFFF
    h = (h + (h >> 17)) & 0xFFFFFFFF
    h ^= (h << 25) & 0xFFFFFFFF
    h = (h + (h >> 6)) & 0xFFFFFFFF

    return h & 0xFFFFFFFF


def unquote(value: str) -> str:
    value = value.strip()
    if not value.startswith('"'):
        return ''
    body = value[1:]
    if body.endswith('"'):
        body = body[:-1]
    out = []
    i = 0
    while i < len(body):
        ch = body[i]
        if ch != '\\':
            out.append(ch)
            i += 1
            continue
        i += 1
        if i >= len(body):
            break
        esc = body[i]
        mapping = {'n': '\n', 't': '\t', 'r': '\r', '"': '"', '\\': '\\'}
        out.append(mapping.get(esc, esc))
        i += 1
    return ''.join(out)


def parse_po(path: Path):
    entries = []
    current = {'msgid': '', 'msgstr': '', 'msgctxt': '', 'plural': False}
    active = None
    header_done = False

    def flush():
        nonlocal current, header_done
        msgid = current['msgid']
        msgstr = current['msgstr']
        if not header_done and msgid == '':
            header_done = True
        elif msgid and msgstr:
            entries.append((msgid, msgstr))
        current = {'msgid': '', 'msgstr': '', 'msgctxt': '', 'plural': False}

    for raw in path.read_text(encoding='utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('msgctxt '):
            if current['msgid'] or current['msgstr']:
                flush()
            current['msgctxt'] = unquote(line[len('msgctxt '):])
            active = 'msgctxt'
        elif line.startswith('msgid_plural '):
            current['plural'] = True
            active = None
        elif line.startswith('msgid '):
            if current['msgid'] or current['msgstr']:
                flush()
            current['msgid'] = unquote(line[len('msgid '):])
            active = 'msgid'
        elif line.startswith('msgstr['):
            # Plural forms are not used by this application.
            current['plural'] = True
            active = None
        elif line.startswith('msgstr '):
            current['msgstr'] = unquote(line[len('msgstr '):])
            active = 'msgstr'
        elif line.startswith('"'):
            if active == 'msgid':
                current['msgid'] += unquote(line)
            elif active == 'msgstr':
                current['msgstr'] += unquote(line)
            elif active == 'msgctxt':
                current['msgctxt'] += unquote(line)

    flush()

    # Contexts are not used.  Drop duplicates/plurals to keep the catalog safe.
    result = []
    seen = set()
    for msgid, msgstr in entries:
        if msgid in seen:
            continue
        seen.add(msgid)
        result.append((msgid, msgstr))
    return result


def compile_lmo(entries, output: Path):
    metadata = b'nplurals=1; plural=0;'
    payload = bytearray()
    index = []

    payload.extend(metadata)
    payload.extend(b'\x00' * ((4 - len(payload) % 4) % 4))
    index.append((0, 0, 0, len(metadata)))

    for msgid, msgstr in entries:
        value = msgstr.encode('utf-8')
        offset = len(payload)
        payload.extend(value)
        payload.extend(b'\x00' * ((4 - len(value) % 4) % 4))
        index.append((sfh_hash(msgid.encode('utf-8')), 1, offset, len(value)))

    index.sort(key=lambda item: item[0])
    index_offset = len(payload)
    for entry in index:
        payload.extend(struct.pack('>IIII', *entry))
    payload.extend(struct.pack('>I', index_offset))

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(payload)
    return len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='input .po file')
    parser.add_argument('output', type=Path, help='output .lmo file')
    args = parser.parse_args()

    entries = parse_po(args.input)
    count = compile_lmo(entries, args.output)
    print(f'compiled {count} translations -> {args.output}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
