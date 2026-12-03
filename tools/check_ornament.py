#!/usr/bin/env python3
"""
挂饰 GLB 预算检查器 — 无需第三方依赖。

用法:
  python tools/check_ornament.py  <文件或目录> [...]
  python tools/check_ornament.py  assets/ornaments/*.glb --json
  python tools/check_ornament.py  assets/ornaments --budget tools/ornament-budget.json

检查项: 三角面、顶点、材质数、贴图数/尺寸、节点数、文件体积、动画/蒙皮/形变、
        挂点(原点应在顶部,几何垂在 -Y)、XZ 居中、包围盒尺寸。

退出码: 0 全部通过 / 1 有违规 / 2 参数或解析错误
"""
from __future__ import annotations

import json
import os
import struct
import sys

# Windows 控制台默认 GBK，输出中文/符号会炸，强制 UTF-8 并容错
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_BUDGET = os.path.join(HERE, "ornament-budget.json")

# glTF primitive mode -> triangles per element count
TRIS_PER_MODE = {4: 1 / 3.0, 5: 1.0, 6: 1.0}  # TRIANGLES, TRIANGLE_STRIP, TRIANGLE_FAN


class GlbError(Exception):
    pass


def parse_glb(path):
    """Return (json_obj, bin_bytes, file_size)."""
    with open(path, "rb") as fh:
        data = fh.read()
    if len(data) < 20:
        raise GlbError("文件太小，不是 GLB")
    magic, version, length = struct.unpack_from("<III", data, 0)
    if data[0:4] != b"glTF":
        raise GlbError("magic 不是 glTF（可能是 .gltf 或压缩格式）")
    if version != 2:
        raise GlbError("glTF 版本 %d，需要 2" % version)
    off = 12
    js, binc = None, b""
    while off + 8 <= len(data):
        clen, ctype = struct.unpack_from("<II", data, off)
        payload = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:      # JSON
            js = json.loads(payload.decode("utf-8"))
        elif ctype == 0x004E4942:    # BIN
            binc = payload
        off += 8 + clen + ((4 - clen % 4) % 4 if clen % 4 else 0)
    if js is None:
        raise GlbError("没有 JSON chunk")
    return js, binc, len(data)


def image_size(j, binc, image):
    """Best-effort width/height for an embedded image."""
    bv_idx = image.get("bufferView")
    if bv_idx is None:
        return (0, 0)  # URI-referenced, can't read offline
    bv = j["bufferViews"][bv_idx]
    start = bv.get("byteOffset", 0)
    blob = binc[start: start + bv["byteLength"]]
    # PNG
    if blob[:8] == b"\x89PNG\r\n\x1a\n":
        if len(blob) >= 24:
            w, h = struct.unpack_from(">II", blob, 16)
            return (w, h)
        return (0, 0)
    # JPEG
    if blob[:2] == b"\xff\xd8":
        i = 2
        while i + 9 < len(blob):
            if blob[i] != 0xFF:
                i += 1
                continue
            marker = blob[i + 1]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                h, w = struct.unpack_from(">HH", blob, i + 5)
                return (w, h)
            seglen = struct.unpack_from(">H", blob, i + 2)[0]
            i += 2 + seglen
        return (0, 0)
    # KTX2
    if blob[:12] == b"\xABKTX 20\xBB\r\n\x1A\n" or blob[:5] == b"\xABKTX ":
        return (-1, -1)
    return (0, 0)


def metrics(path):
    j, binc, fsize = parse_glb(path)
    accs = j.get("accessors", [])
    meshes = j.get("meshes", [])

    tris = 0
    verts = 0
    prims = 0
    mats_used = set()
    mins = [1e9, 1e9, 1e9]
    maxs = [-1e9, -1e9, -1e9]
    has_uv = False
    non_tri = False

    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            prims += 1
            mode = prim.get("mode", 4)
            attrs = prim.get("attributes", {})
            pos = attrs.get("POSITION")
            if pos is not None:
                acc = accs[pos]
                verts += acc["count"]
                if "min" in acc and "max" in acc:
                    for k in range(3):
                        mins[k] = min(mins[k], acc["min"][k])
                        maxs[k] = max(maxs[k], acc["max"][k])
            if "TEXCOORD_0" in attrs:
                has_uv = True
            if "indices" in prim:
                cnt = accs[prim["indices"]]["count"]
            else:
                cnt = accs[pos]["count"] if pos is not None else 0
            if mode in TRIS_PER_MODE:
                tris += cnt * TRIS_PER_MODE[mode]
            else:
                non_tri = True
            if "material" in prim:
                mats_used.add(prim["material"])

    has_bbox = maxs[0] > -1e8
    dims = [round(maxs[k] - mins[k], 4) for k in range(3)] if has_bbox else [0, 0, 0]

    images = j.get("images", [])
    img_sizes = [image_size(j, binc, im) for im in images]
    tex_max = max([max(w, h) for (w, h) in img_sizes if w > 0 and h > 0] or [0])

    return {
        "name": os.path.basename(path),
        "tris": int(round(tris)),
        "verts": verts,
        "prims": prims,
        "materials": len(j.get("materials", [])),
        "materials_used": len(mats_used),
        "images": len(images),
        "image_sizes": img_sizes,
        "tex_max": tex_max,
        "nodes": len(j.get("nodes", [])),
        "bytes": fsize,
        "animations": len(j.get("animations", [])),
        "skins": len(j.get("skins", [])),
        "has_morph": any("targets" in p for m in meshes for p in m.get("primitives", [])),
        "has_uv": has_uv,
        "non_tri": non_tri,
        "bbox_min": [round(v, 4) for v in mins] if has_bbox else None,
        "bbox_max": [round(v, 4) for v in maxs] if has_bbox else None,
        "dims": dims,
        "size": round(max(dims), 4) if has_bbox else 0.0,
        "root_nodes": len(j.get("scenes", [{}])[j.get("scene", 0)].get("nodes", [])),
        "cameras": len(j.get("cameras", [])),
    }


def spec_for(name, budget):
    stem = os.path.splitext(name)[0]
    key = stem.split("_")[-1].lower() if "_" in stem else stem.lower()
    merged = dict(budget.get("default", {}))
    targets = budget.get("targets", {})
    hit = None
    for k, v in targets.items():
        if k.lower() == key or key.startswith(k.lower()):
            hit = v
            merged.update(v)
            break
    if hit is None:
        for k, v in targets.items():
            if k.lower() in stem.lower():
                hit = v
                merged.update(v)
                break
    return merged


def check(m, spec):
    bad = []
    warn = []

    if m["tris"] > spec["maxTris"]:
        bad.append("三角面 %d > 上限 %d" % (m["tris"], spec["maxTris"]))
    if m["verts"] > spec["maxVerts"]:
        bad.append("顶点 %d > 上限 %d" % (m["verts"], spec["maxVerts"]))
    if m["materials"] > spec["maxMaterials"]:
        bad.append("材质 %d > 上限 %d（每件只能 1 个）" % (m["materials"], spec["maxMaterials"]))
    if m["images"] > spec["maxImages"]:
        bad.append("贴图 %d 张 > 上限 %d" % (m["images"], spec["maxImages"]))
    if m["tex_max"] > spec["maxImageSize"]:
        bad.append("贴图边长 %dpx > 上限 %dpx" % (m["tex_max"], spec["maxImageSize"]))
    if m["nodes"] > spec["maxNodes"]:
        bad.append("节点 %d > 上限 %d（多余的 empty/相机/灯要删）" % (m["nodes"], spec["maxNodes"]))
    if m["bytes"] > spec["maxBytes"]:
        bad.append("文件 %d KB > 上限 %d KB" % (m["bytes"] // 1024, spec["maxBytes"] // 1024))
    if m["animations"] and not spec["allowAnimations"]:
        bad.append("含动画（挂饰应为静态刚体）")
    if m["skins"] and not spec["allowSkins"]:
        bad.append("含蒙皮（挂饰不做蒙皮）")
    if m["has_morph"] and not spec["allowMorph"]:
        bad.append("含形变目标 morph（不需要）")
    if m["cameras"]:
        bad.append("含相机（导出时只勾选 mesh）")
    if m["non_tri"]:
        bad.append("含非三角面图元，导出前要三角化")
    if not m["has_uv"]:
        warn.append("没有 UV，贴图无法正确映射")

    if spec.get("pivotTop") and m["bbox_max"] and m["size"] > 0:
        top = m["bbox_max"][1]
        bottom = m["bbox_min"][1]
        if bottom > -0.001 * m["size"]:
            bad.append("几何没有垂在原点下方（min.y=%s），挂点应在原点" % bottom)
        if abs(top) > 0.06 * m["size"]:
            bad.append("挂点偏移：max.y=%s，原点应落在挂环处（容差 6%% 高度）" % top)

    if spec.get("maxAbsXZ") and m["bbox_min"] and m["bbox_max"]:
        cx = (m["bbox_min"][0] + m["bbox_max"][0]) / 2
        cz = (m["bbox_min"][2] + m["bbox_max"][2]) / 2
        if abs(cx) > spec["maxAbsXZ"] or abs(cz) > spec["maxAbsXZ"]:
            warn.append("XZ 未居中 (cx=%.3f, cz=%.3f)" % (cx, cz))

    if "size" in spec and m["size"] > 0:
        want = spec["size"]
        if not (0.6 * want <= m["size"] <= 1.6 * want):
            warn.append("尺寸 %.3f 偏离建议 %.3f（1 unit = 树高 1.0）" % (m["size"], want))

    return bad, warn


def gather(paths):
    files = []
    for p in paths:
        if os.path.isdir(p):
            for root, _dirs, names in os.walk(p):
                for n in names:
                    if n.lower().endswith(".glb"):
                        files.append(os.path.join(root, n))
        elif os.path.isfile(p):
            files.append(p)
    return sorted(files)


def main(argv):
    as_json = "--json" in argv
    argv = [a for a in argv if a != "--json"]
    budget_path = DEFAULT_BUDGET
    if "--budget" in argv:
        i = argv.index("--budget")
        budget_path = argv[i + 1]
        del argv[i:i + 2]
    if not argv:
        print(__doc__)
        return 2

    with open(budget_path, "r", encoding="utf-8-sig") as fh:
        budget = json.load(fh)

    files = gather(argv)
    if not files:
        print("没有找到 .glb 文件")
        return 2

    results = []
    failed = 0
    for path in files:
        try:
            m = metrics(path)
        except GlbError as e:
            results.append({"name": os.path.basename(path), "error": str(e)})
            failed += 1
            continue
        spec = spec_for(m["name"], budget)
        bad, warn = check(m, spec)
        if bad:
            failed += 1
        results.append({**m, "spec_maxTris": spec["maxTris"], "violations": bad, "warnings": warn})

    if as_json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0 if failed == 0 else 1

    total_tris = 0
    print("%-24s %7s %7s %5s %6s %7s %8s  %s" % ("FILE", "TRIS", "VERTS", "MAT", "TEX", "SIZE", "KB", "STATUS"))
    print("-" * 96)
    for r in results:
        if "error" in r:
            print("%-24s %7s %7s %5s %6s %7s %8s  %s" % (r["name"], "-", "-", "-", "-", "-", "-", "PARSE FAIL: " + r["error"]))
            continue
        total_tris += r["tris"]
        ok = not r["violations"]
        status = "OK" if ok else "FAIL"
        print("%-24s %7d %7d %5d %6d %7.3f %7dK  %s" % (
            r["name"], r["tris"], r["verts"], r["materials"],
            r["tex_max"], r["size"], r["bytes"] // 1024, status))
        for v in r["violations"]:
            print("    [x] " + v)
        for w in r["warnings"]:
            print("    [-] " + w)

    print("-" * 96)
    print("合计 %d 件，三角面 %d，最重一件 %d 面 × 18 件 = %d 面"
          % (len(results), total_tris,
             max([r["tris"] for r in results if "tris" in r] or [0]),
             max([r["tris"] for r in results if "tris" in r] or [0]) * 18))
    print("结论: " + ("全部通过" if failed == 0 else "%d 件不通过" % failed))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
