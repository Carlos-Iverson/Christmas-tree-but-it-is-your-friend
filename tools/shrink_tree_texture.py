#!/usr/bin/env python
"""Shrink the tree GLB's biggest texture without touching geometry or animation.

The 2048x2048 base colour map is 715 KB of the 2.36 MB file — on a phone it is
drawn at ~400 px wide, so 1024 is plenty. We re-encode just that image, then
rebuild the BIN chunk (every bufferView re-aligned to 4 bytes) and rewrite the
JSON offsets. Geometry, skinning and all six animation clips stay byte-identical.

    python tools/shrink_tree_texture.py [--max-size 1024] [--quality 80] [--dry-run]
"""

import argparse
import io
import json
import os
import shutil
import struct
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
GLB = os.path.join(ROOT, "assets", "xmastree.glb")
BACKUP_DIR = os.path.join(HERE, "backup")


def read_glb(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack("<III", data[:12])
    if magic != 0x46546C67:
        raise SystemExit("not a glb")
    off = 12
    json_chunk = bin_chunk = None
    while off < length:
        clen, ctype = struct.unpack("<II", data[off:off + 8])
        body = data[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            json_chunk = body
        elif ctype == 0x004E4942:
            bin_chunk = body
        off += 8 + clen
    return json.loads(json_chunk.decode("utf-8")), bin_chunk, version


def write_glb(path, gltf, bin_chunk, version=2):
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    tail = bin_chunk + b"\x00" * ((4 - len(bin_chunk) % 4) % 4)

    out = bytearray()
    out += struct.pack("<III", 0x46546C67, version, 12 + 8 + len(js) + 8 + len(tail))
    out += struct.pack("<II", len(js), 0x4E4F534A) + js
    out += struct.pack("<II", len(tail), 0x004E4942) + tail
    open(path, "wb").write(bytes(out))
    return len(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-size", type=int, default=1024)
    ap.add_argument("--quality", type=int, default=80)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    gltf, bin_chunk, version = read_glb(GLB)
    views = gltf["bufferViews"]
    images = gltf.get("images", [])

    # 1) 找到最大的图片
    best = None
    for i, im in enumerate(images):
        bv = views[im["bufferView"]]
        if best is None or bv["byteLength"] > views[best[1]["bufferView"]]["byteLength"]:
            best = (i, im)
    if best is None:
        raise SystemExit("no images")
    idx, img_def = best
    bv_idx = img_def["bufferView"]
    bv = views[bv_idx]
    start = bv.get("byteOffset", 0)
    raw = bin_chunk[start:start + bv["byteLength"]]

    src = Image.open(io.BytesIO(raw)).convert("RGB")
    w, h = src.size
    scale = min(1.0, args.max_size / max(w, h))
    if scale >= 1.0:
        print(f"image[{idx}] 已经是 {w}x{h}，不用缩")
        return
    dst = src.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
    buf = io.BytesIO()
    dst.save(buf, "JPEG", quality=args.quality, optimize=True, progressive=False)
    new_raw = buf.getvalue()

    print(f"image[{idx}] {w}x{h} {len(raw)//1024} KB  →  {dst.size[0]}x{dst.size[1]} {len(new_raw)//1024} KB")
    if args.dry_run:
        print("dry run，不写文件")
        return

    # 2) 重建 BIN：按 bufferView 顺序重排，4 字节对齐
    new_views = []
    chunks = []
    cursor = 0
    for i, v in enumerate(views):
        if i == bv_idx:
            payload = new_raw
        else:
            s = v.get("byteOffset", 0)
            payload = bin_chunk[s:s + v["byteLength"]]
        pad = (4 - cursor % 4) % 4
        if pad:
            chunks.append(b"\x00" * pad)
            cursor += pad
        nv = dict(v)
        nv["byteOffset"] = cursor
        nv["byteLength"] = len(payload)
        new_views.append(nv)
        chunks.append(payload)
        cursor += len(payload)

    new_bin = b"".join(chunks)
    gltf["bufferViews"] = new_views
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    # 3) 备份 + 写回
    os.makedirs(BACKUP_DIR, exist_ok=True)
    bak = os.path.join(BACKUP_DIR, "xmastree.glb.orig")
    if not os.path.exists(bak):
        shutil.copy2(GLB, bak)
        print("备份 →", bak)

    total = write_glb(GLB, gltf, new_bin, version)
    print(f"新文件 {total//1024} KB（原 {os.path.getsize(bak)//1024} KB，省 {(os.path.getsize(bak)-total)//1024} KB）")


if __name__ == "__main__":
    main()
