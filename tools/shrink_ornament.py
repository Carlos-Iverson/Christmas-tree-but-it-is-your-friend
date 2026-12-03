#!/usr/bin/env python3
"""
挂饰瘦身流水线（Blender 4.3 headless）。

对 Tripo 直出的高模（数百万面）做：逐对象拆分、焊接、剥离动画/蒙皮、
分级减面、挂点归零、尺寸归一、贴图降采样、精简材质节点、导出 GLB。

用法:
  & "...\blender.exe" -b --factory-startup -P tools\shrink_ornament.py -- `
      <输入.glb 或 文件夹> <输出目录> --tris 800 --size 0.07 --max-tex 512 [--jpeg]

关键行为:
  * 文件里每个 mesh 对象单独输出一件（Tripo 的"素材合集"会被自动拆开）
  * 尺寸按**每个对象**归一化到 --size（最长边 = 树高的 7%）
  * 贴图只保留 Base Color，法线/粗糙度/金属度贴图全部丢弃
  * 分级减面，每次最多减到 20%，避免一次性 2500:1 的塌陷
"""
import json
import os
import sys
import time

import bpy
from mathutils import Matrix, Vector

RATIO_FLOOR = 0.20   # 每轮最多减到 20%
MAX_PASSES = 9


def args():
    raw = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(raw) < 2:
        raise SystemExit("需要 <输入> <输出目录>")
    opts = {"src": raw[0], "out": raw[1], "tris": 800, "size": 0.07,
            "max_tex": 512, "jpeg": False}
    i = 2
    while i < len(raw):
        a = raw[i]
        if a == "--tris":
            opts["tris"] = int(raw[i + 1]); i += 2
        elif a == "--size":
            opts["size"] = float(raw[i + 1]); i += 2
        elif a == "--max-tex":
            opts["max_tex"] = int(raw[i + 1]); i += 2
        elif a == "--jpeg":
            opts["jpeg"] = True; i += 1
        else:
            raise SystemExit("未知参数 " + a)
    return opts


def tri_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def strip_extras():
    for o in list(bpy.data.objects):
        if o.type == "ARMATURE":
            bpy.data.objects.remove(o, do_unlink=True)
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        o.animation_data_clear()
        o.modifiers.clear()
        if o.data.shape_keys:
            o.shape_key_clear()
        o.vertex_groups.clear()
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)


def simplify_materials():
    """只留 Base Color / Alpha，丢掉法线、粗糙度、金属度贴图。"""
    dropped = 0
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        keep_inputs = {"Base Color", "Alpha"}
        for sock in list(bsdf.inputs):
            if sock.name in keep_inputs:
                continue
            if sock.is_linked:
                for link in list(sock.links):
                    nt.links.remove(link)
                dropped += 1
        # 清理不再连出任何东西的贴图节点。
        # 注意：不能用 link.from_node is node 判断，Blender RNA 包装对象身份比较不可靠，
        # 会导致把所有贴图节点误删（贴图丢失的根因）。
        for node in list(nt.nodes):
            if node.type != "TEX_IMAGE":
                continue
            if not any(out.is_linked for out in node.outputs):
                nt.nodes.remove(node)
                dropped += 1
        # 金属度统一压到 0，粗糙度给个中庸值（场景无环境贴图，纯金属会渲染成黑）
        for name, val in (("Metallic", 0.0), ("Roughness", 0.72)):
            sock = bsdf.inputs.get(name)
            if sock is not None and not sock.is_linked:
                sock.default_value = val
    # 删掉没有被任何材质引用的贴图，避免打包进 GLB
    used = set()
    for mat in bpy.data.materials:
        if mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
                    used.add(node.image.name)
    for img in list(bpy.data.images):
        if img.name not in used and img.users == 0:
            bpy.data.images.remove(img)
    return dropped


def downscale_images(max_tex):
    changed = []
    for img in bpy.data.images:
        if img.size[0] == 0:
            continue
        w, h = img.size
        if max(w, h) > max_tex:
            f = max_tex / float(max(w, h))
            img.scale(max(1, int(w * f)), max(1, int(h * f)))
            changed.append((img.name, (w, h), img.size[:]))
    return changed


def clean_geom(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-6)
    bpy.ops.mesh.delete_loose()
    bpy.ops.mesh.dissolve_degenerate(threshold=1e-7)
    bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY", ngon_method="BEAUTY")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=1.0472)
    except Exception:
        pass


def decimate_to(obj, target):
    """分级减面，避免一次 2000:1 的塌陷。"""
    passes = 0
    while passes < MAX_PASSES:
        cur = tri_count(obj)
        if cur <= target * 1.08:
            break
        ratio = max(target / float(cur), RATIO_FLOOR)
        mod = obj.modifiers.new("decim", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        passes += 1
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=1.0472)
    except Exception:
        pass
    return tri_count(obj), passes


def origin_top(obj):
    bb = [Vector(c) for c in obj.bound_box]
    cx = (min(v.x for v in bb) + max(v.x for v in bb)) / 2.0
    cy = (min(v.y for v in bb) + max(v.y for v in bb)) / 2.0
    top = max(v.z for v in bb)
    obj.data.transform(Matrix.Translation(Vector((-cx, -cy, -top))))
    obj.data.update()


def normalize(obj, size):
    bb = [Vector(c) for c in obj.bound_box]
    dims = [max(v[i] for v in bb) - min(v[i] for v in bb) for i in range(3)]
    big = max(dims)
    if big <= 0:
        return 1.0
    f = size / big
    obj.data.transform(Matrix.Scale(f, 4))
    obj.data.update()
    return f


def process_one(path, opts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    t0 = time.time()
    bpy.ops.import_scene.gltf(filepath=path)
    strip_extras()
    dropped = simplify_materials()
    tex_changed = downscale_images(opts["max_tex"])

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    results = []
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    for o in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        raw = tri_count(o)
        clean_geom(o)
        shrunk, passes = decimate_to(o, opts["tris"])
        origin_top(o)
        normalize(o, opts["size"])

        stem = os.path.splitext(os.path.basename(path))[0]
        if len(stem) > 18:
            stem = stem[:10]
        safe = "".join(ch if (ch.isalnum() or ch in "-_") else "_" for ch in o.name)
        out = os.path.join(opts["out"], "%s__%s.glb" % (stem, safe[:24]))
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.export_scene.gltf(
            filepath=out,
            export_format="GLB",
            use_selection=True,
            export_animations=False,
            export_apply=True,
            export_skins=False,
            export_morph=False,
            export_image_format="JPEG" if opts["jpeg"] else "AUTO",
        )
        results.append({
            "object": o.name,
            "tris_raw": raw,
            "tris": shrunk,
            "passes": passes,
            "out": out,
            "bytes": os.path.getsize(out) if os.path.exists(out) else 0,
        })
        print("SHRUNK %-22s %9d -> %5d  (%d passes) %s  %dKB"
              % (o.name[:22], raw, shrunk, passes, os.path.basename(out),
                 results[-1]["bytes"] // 1024))

    return {
        "src": os.path.basename(path),
        "seconds": round(time.time() - t0, 1),
        "materials_dropped_channels": dropped,
        "images_downscaled": len(tex_changed),
        "pieces": results,
    }


def main():
    opts = args()
    os.makedirs(opts["out"], exist_ok=True)
    src = opts["src"]
    files = ([os.path.join(src, f) for f in sorted(os.listdir(src)) if f.lower().endswith(".glb")]
             if os.path.isdir(src) else [src])

    report = {"tris_target": opts["tris"], "size": opts["size"],
              "max_tex": opts["max_tex"], "files": []}
    for f in files:
        print("=" * 70)
        print("PROCESS", os.path.basename(f))
        try:
            report["files"].append(process_one(f, opts))
        except Exception as e:  # noqa: BLE001
            print("SHRINK_ERROR %s: %r" % (os.path.basename(f), e))
            report["files"].append({"src": os.path.basename(f), "error": repr(e)})

    rp = os.path.join(opts["out"], "_shrink-report.json")
    with open(rp, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)
    total = sum(len(f.get("pieces", [])) for f in report["files"])
    print("=" * 70)
    print("DONE pieces=%d report=%s" % (total, rp))


try:
    main()
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    print("PIPELINE_ERROR: %r" % (e,))
    sys.exit(4)
