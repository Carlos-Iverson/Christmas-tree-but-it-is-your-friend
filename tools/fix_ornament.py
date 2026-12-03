#!/usr/bin/env python3
"""
挂饰模型自动修复器（Blender 4.3 headless）。

对不合格的挂饰模型做可自动化的部分：焊接、三角化、减面、清动画/蒙皮/形变、
应用变换、挂点归零、尺寸归一化、重算法线、导出 GLB。

用法（PowerShell）:
  & "C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" -b --factory-startup `
      -P tools\fix_ornament.py -- <输入> <输出.glb> --tris 350 --size 0.06 [--keep-ratio 0.5]

参数:
  --tris N        目标三角面上限（默认取 ornament-budget.json 里同名条目的 maxTris）
  --size S        目标尺寸（最长边，单位=树高1.0），默认沿用原模型
  --keep-ratio    减面比例下限保护：若需要减到低于该比例则拒绝并报错（默认 0.15）
  --no-center     不动原点
  --report FILE   把处理前后统计写到 JSON

会跳过（不自动处理）的项：材质数量、贴图尺寸/合并图集 —— 这些需要人工决策，
脚本只在最后打印提示。
"""
import json
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
BUDGET = os.path.join(HERE, "ornament-budget.json")


def argv_after_ddash():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def parse_args(raw):
    if len(raw) < 2:
        raise SystemExit("需要 <输入> <输出.glb>")
    opts = {"src": raw[0], "dst": raw[1], "tris": None, "size": None,
            "keep_ratio": 0.15, "center": True, "report": None}
    i = 2
    while i < len(raw):
        a = raw[i]
        if a == "--tris":
            opts["tris"] = int(raw[i + 1]); i += 2
        elif a == "--size":
            opts["size"] = float(raw[i + 1]); i += 2
        elif a == "--keep-ratio":
            opts["keep_ratio"] = float(raw[i + 1]); i += 2
        elif a == "--no-center":
            opts["center"] = False; i += 1
        elif a == "--report":
            opts["report"] = raw[i + 1]; i += 2
        else:
            raise SystemExit("未知参数 " + a)
    return opts


def tri_count(obj):
    me = obj.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def import_any(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".glb" or ext == ".gltf":
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=path)
    elif ext in (".ply", ".stl"):
        bpy.ops.wm.ply_import(filepath=path) if ext == ".ply" else bpy.ops.wm.stl_import(filepath=path)
    else:
        raise SystemExit("不支持的格式: " + ext)


def strip_rig():
    """删掉骨骼、清动画/形态键/顶点组，把挂饰变成静态刚体。
    注意：先删骨骼再取 mesh 列表，否则会持有已删除对象的引用。"""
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


def ensure_single_mesh():
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise SystemExit("文件里没有 mesh")
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def clean_mesh(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)          # 焊接
    bpy.ops.mesh.delete_loose()                          # 去孤立点/线
    bpy.ops.mesh.dissolve_degenerate(threshold=1e-6)     # 去退化面
    bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY", ngon_method="BEAUTY")  # 三角化
    bpy.ops.mesh.normals_make_consistent(inside=False)   # 法线朝外
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=1.0472)  # 60° 自动平滑
    except Exception:
        pass
    if hasattr(obj.data, "use_auto_smooth"):   # 4.0 及更早才有
        obj.data.use_auto_smooth = True


def decimate(obj, target, keep_ratio):
    before = tri_count(obj)
    if before <= target:
        return before, before
    ratio = target / float(before)
    if ratio < keep_ratio:
        raise SystemExit(
            "需要减到 %.0f%%，低于安全下限 %.0f%% —— 这件模型可能本身建错了，"
            "建议重做而不是硬减（当前 %d 面，目标 %d 面）"
            % (ratio * 100, keep_ratio * 100, before, target))
    mod = obj.modifiers.new("decim", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return before, tri_count(obj)


def origin_to_hanger(obj):
    """把原点移到包围盒顶面中心，几何垂在 -Z（导出后即 -Y）。"""
    bb = [Vector(c) for c in obj.bound_box]
    cx = (min(v.x for v in bb) + max(v.x for v in bb)) / 2.0
    cy = (min(v.y for v in bb) + max(v.y for v in bb)) / 2.0
    top = max(v.z for v in bb)
    obj.data.transform(Matrix.Translation(Vector((-cx, -cy, -top))))
    obj.data.update()


def normalize_size(obj, target):
    if not target:
        return None
    bb = [Vector(c) for c in obj.bound_box]
    dims = (max(v.x for v in bb) - min(v.x for v in bb),
            max(v.y for v in bb) - min(v.y for v in bb),
            max(v.z for v in bb) - min(v.z for v in bb))
    biggest = max(dims)
    if biggest <= 0:
        return None
    factor = target / biggest
    obj.data.transform(Matrix.Scale(factor, 4))
    obj.data.update()
    return factor


def main():
    opts = parse_args(argv_after_ddash())
    src, dst = opts["src"], opts["dst"]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    import_any(src)
    strip_rig()
    obj = ensure_single_mesh()

    target = opts["tris"]
    if target is None:
        stem = os.path.splitext(os.path.basename(src))[0].lower()
        try:
            with open(BUDGET, "r", encoding="utf-8-sig") as fh:
                budget = json.load(fh)
            for key, spec in budget.get("targets", {}).items():
                if key in stem:
                    target = spec["maxTris"]
                    break
            if target is None:
                target = budget.get("default", {}).get("maxTris", 600)
        except Exception:
            target = 600

    raw_tris = tri_count(obj)
    clean_mesh(obj)
    before, after = decimate(obj, target, opts["keep_ratio"])
    if opts["center"]:
        origin_to_hanger(obj)
    factor = normalize_size(obj, opts["size"])

    mats = len(obj.data.materials)
    images = sorted({img.name for img in bpy.data.images if img.source == "FILE" or img.packed_file})

    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format="GLB",
        use_selection=True,
        export_animations=False,
        export_apply=True,
        export_yup=True,
        export_skins=False,
        export_morph=False,
    )

    report = {
        "src": src,
        "dst": dst,
        "tris_raw": raw_tris,
        "tris_before": before,
        "tris_after": after,
        "target": target,
        "size_factor": factor,
        "materials": mats,
        "images": images,
        "bytes": os.path.getsize(dst) if os.path.exists(dst) else 0,
    }

    print("=" * 60)
    print("清理完成: %s" % os.path.basename(src))
    print("  三角面  %d (导入时) -> %d (焊接/三角化后) -> %d (目标 %d)"
          % (raw_tris, before, after, target))
    if factor:
        print("  尺寸缩放 x%.4f" % factor)
    if mats > 1:
        print("  [待人工] 仍有 %d 个材质，需要合并成 1 个并合图集" % mats)
    if images:
        print("  [待人工] 贴图: %s" % ", ".join(images))
    print("  输出 %s (%d KB)" % (dst, report["bytes"] // 1024))
    print("=" * 60)

    if opts["report"]:
        with open(opts["report"], "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)


try:
    main()
except SystemExit as e:
    print("FIX_FAILED: %s" % e)
    sys.exit(3)
except Exception as e:  # noqa: BLE001
    print("FIX_ERROR: %r" % (e,))
    sys.exit(4)
