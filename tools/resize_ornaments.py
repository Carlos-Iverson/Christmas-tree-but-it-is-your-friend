#!/usr/bin/env python3
"""
按 ornament-sizes.json 把已入库的挂饰缩放到目标尺寸（原地覆盖）。

只动顶点坐标，不改拓扑/贴图/挂点，所以面数和文件体积基本不变。

用法:
  & "...\blender.exe" -b --factory-startup -P tools\resize_ornaments.py -- `
      <挂饰目录> [--dry]
"""
import json
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SIZES = os.path.join(HERE, "ornament-sizes.json")


def args():
    raw = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if not raw:
        raise SystemExit("需要 <挂饰目录>")
    return raw[0], "--dry" in raw


def target_for(name, sizes):
    key = os.path.splitext(name)[0]
    key = key[4:] if key.startswith("ORN_") else key
    key = key.split("_")[0].lower()
    if key in sizes:
        return sizes[key]
    for k, v in sizes.items():
        if k in name.lower():
            return v
    return None


def world_size(obj):
    # 不用 obj.bound_box：mesh 数据直接变换后它是缓存值，会报出旧的尺寸
    mw = obj.matrix_world
    if not obj.data.vertices:
        return 0.0
    pts = [mw @ v.co for v in obj.data.vertices]
    return max(max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3))


def main():
    folder, dry = args()
    with open(SIZES, "r", encoding="utf-8-sig") as fh:
        sizes = json.load(fh)

    files = sorted(f for f in os.listdir(folder) if f.lower().endswith(".glb"))
    for f in files:
        target = target_for(f, sizes)
        if target is None:
            print("SKIP  %-22s 没有尺寸配置" % f)
            continue
        path = os.path.join(folder, f)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        if len(meshes) != 1:
            print("WARN  %-22s 含 %d 个 mesh，只处理第一个" % (f, len(meshes)))
        obj = meshes[0]
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        before = world_size(obj)
        if before <= 0:
            print("SKIP  %-22s 尺寸为 0" % f)
            continue
        factor = target / before
        obj.data.transform(Matrix.Scale(factor, 4))
        obj.data.update()
        after = world_size(obj)
        print("RESIZE %-22s %.4f -> %.4f  (x%.4f) %s"
              % (f, before, after, factor, "[dry]" if dry else ""))

        if dry:
            continue
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True,
            export_animations=False, export_apply=True,
            export_skins=False, export_morph=False, export_image_format="AUTO")
    print("RESIZE_DONE")


try:
    main()
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    print("RESIZE_ERROR: %r" % (e,))
    sys.exit(4)
