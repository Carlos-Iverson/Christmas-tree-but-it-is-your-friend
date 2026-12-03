"""
减面质量曲线：把头部球（5,120 面）依次减到多个档位并渲染，
用来量化「collapse 减面的安全区间」。

用法:
  & "C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" -b --factory-startup `
      -P tools\demo_decimate.py
"""
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "assets", "xmastree.glb")
OUT_DIR = os.path.join(ROOT, "preview")
STEPS = [None, 1600, 900, 500]   # None = 原始


def setup_scene():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = 520
    sc.render.resolution_y = 520
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "SINGLE"
    sh.single_color = (0.55, 0.65, 0.52)
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.curvature_ridge_factor = 1.6
    sh.curvature_valley_factor = 1.3
    sh.show_shadows = True
    sh.show_object_outline = False


def frame_object(obj):
    bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    center = sum(bb, Vector((0, 0, 0))) / 8.0
    size = max((max(v[i] for v in bb) - min(v[i] for v in bb)) for i in range(3))
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 60
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    direction = Vector((0.55, -1.0, 0.38)).normalized()
    cam.location = center + direction * (size * 2.1)
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


def tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)

    target = None
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        if any(m and m.name.startswith("MAT_Face_Ball") for m in o.data.materials):
            target = o
            break
    if target is None:
        print("DEMO_FAILED: 没找到 MAT_Face_Ball")
        sys.exit(3)

    for o in list(bpy.context.scene.objects):
        if o is not target and o.type != "CAMERA":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    setup_scene()
    frame_object(target)

    original_mesh = target.data.copy()
    original = tris(target)
    print("ORIGINAL %d" % original)

    for step in STEPS:
        target.modifiers.clear()
        target.data = original_mesh.copy()      # 每档从原始网格重来
        target.data.calc_loop_triangles()
        if step is not None:
            mod = target.modifiers.new("decim", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = step / float(original)
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)
            bpy.ops.object.shade_smooth()
        got = tris(target)
        name = "orig" if step is None else str(step)
        path = os.path.join(OUT_DIR, "decim-step-%s.png" % name)
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print("RESULT step=%-8s actual=%d pct=%.1f%% file=%s"
              % (name, got, 100.0 * got / original, os.path.basename(path)))


try:
    main()
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    print("DEMO_ERROR: %r" % (e,))
    sys.exit(4)
