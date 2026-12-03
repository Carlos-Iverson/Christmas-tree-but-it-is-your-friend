#!/usr/bin/env python3
"""
生成两个测试 GLB，用来验证 check_ornament.py 的拦截能力：
  _test/ORN_cranberry_ok.glb    —— 完全合规（12 面、1 材质、64px 贴图、挂点在原点顶部）
  _test/ORN_bad.glb             —— 故意违规（5000 面、3 材质、无 UV、挂点在几何中心）
跑法: python tools/make_test_assets.py && python tools/check_ornament.py tools/_test
"""
import io
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "_test")


def png_bytes(size=64):
    try:
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (size, size), (200, 60, 60)).save(buf, format="PNG")
        return buf.getvalue()
    except ImportError:
        # 1x1 空白 PNG 兜底
        import zlib
        def chunk(tag, data):
            c = tag + data
            return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
        ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
        raw = b"\x00\xff\xff\xff"
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
                chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def build_glb(gltf, binblob):
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    bn = binblob + b"\x00" * ((4 - len(binblob) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bn)
    out = b"glTF" + struct.pack("<II", 2, total)
    out += struct.pack("<I", len(js)) + b"JSON" + js
    out += struct.pack("<I", len(bn)) + b"BIN\x00" + bn
    return out


def box_asset():
    """12 面盒子，挂点在原点(顶面中心)，垂在 -Y。"""
    h = 0.06
    verts = [
        (-h / 2, -h, h / 2), (h / 2, -h, h / 2), (h / 2, 0, h / 2), (-h / 2, 0, h / 2),
        (-h / 2, -h, -h / 2), (h / 2, -h, -h / 2), (h / 2, 0, -h / 2), (-h / 2, 0, -h / 2),
    ]
    tris = [
        0, 1, 2, 0, 2, 3,   # 前
        5, 4, 7, 5, 7, 6,   # 后
        4, 0, 3, 4, 3, 7,   # 左
        1, 5, 6, 1, 6, 2,   # 右
        3, 2, 6, 3, 6, 7,   # 顶
        4, 5, 1, 4, 1, 0,   # 底
    ]
    uvs = [(0, 0), (1, 0), (1, 1), (0, 1)] * 2
    pos_bytes = b"".join(struct.pack("<3f", *v) for v in verts)
    uv_bytes = b"".join(struct.pack("<2f", *t) for t in uvs)
    idx_bytes = b"".join(struct.pack("<H", i) for i in tris)
    img = png_bytes(64)

    blob = pos_bytes + uv_bytes + idx_bytes + img
    o_pos, o_uv = 0, len(pos_bytes)
    o_idx = o_uv + len(uv_bytes)
    o_img = o_idx + len(idx_bytes)

    gltf = {
        "asset": {"version": "2.0", "generator": "test-asset"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "ORN_cranberry"}],
        "meshes": [{
            "name": "ORN_cranberry",
            "primitives": [{
                "attributes": {"POSITION": 0, "TEXCOORD_0": 1},
                "indices": 2, "material": 0, "mode": 4,
            }],
        }],
        "materials": [{
            "name": "MAT_ORN",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicFactor": 0.0, "roughnessFactor": 0.7,
            },
        }],
        "textures": [{"source": 0}],
        "images": [{"bufferView": 3, "mimeType": "image/png"}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(verts), "type": "VEC3",
             "min": [-h / 2, -h, -h / 2], "max": [h / 2, 0, h / 2]},
            {"bufferView": 1, "componentType": 5126, "count": len(uvs), "type": "VEC2"},
            {"bufferView": 2, "componentType": 5123, "count": len(tris), "type": "SCALAR"},
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": o_pos, "byteLength": len(pos_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": o_uv, "byteLength": len(uv_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": o_idx, "byteLength": len(idx_bytes), "target": 34963},
            {"buffer": 0, "byteOffset": o_img, "byteLength": len(img)},
        ],
        "buffers": [{"byteLength": len(blob)}],
    }
    return build_glb(gltf, blob)


def bad_asset():
    """5000 面 / 3 材质 / 无 UV / 挂点在中心 —— 应当被全部拦下。"""
    n = 50
    verts, tris = [], []
    for r in range(n + 1):
        for c in range(n + 1):
            x = -0.15 + 0.3 * c / n
            y = -0.15 + 0.3 * r / n
            verts.append((x, y, 0.0))
    for r in range(n):
        for c in range(n):
            a = r * (n + 1) + c
            tris += [a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1]

    pos_bytes = b"".join(struct.pack("<3f", *v) for v in verts)
    idx_bytes = b"".join(struct.pack("<I", i) for i in tris)
    blob = pos_bytes + idx_bytes

    gltf = {
        "asset": {"version": "2.0", "generator": "test-asset"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "ORN_bad"}],
        "meshes": [{"name": "ORN_bad", "primitives": [{
            "attributes": {"POSITION": 0}, "indices": 1, "material": 0, "mode": 4,
        }]}],
        "materials": [{"name": "a"}, {"name": "b"}, {"name": "c"}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(verts), "type": "VEC3",
             "min": [-0.15, -0.15, 0.0], "max": [0.15, 0.15, 0.0]},
            {"bufferView": 1, "componentType": 5125, "count": len(tris), "type": "SCALAR"},
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(pos_bytes)},
            {"buffer": 0, "byteOffset": len(pos_bytes), "byteLength": len(idx_bytes)},
        ],
        "buffers": [{"byteLength": len(blob)}],
    }
    return build_glb(gltf, blob)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, data in (("ORN_cranberry_ok.glb", box_asset()), ("ORN_bad.glb", bad_asset())):
        path = os.path.join(OUT, name)
        with open(path, "wb") as fh:
            fh.write(data)
        print("wrote %s (%d bytes)" % (path, len(data)))


if __name__ == "__main__":
    main()
