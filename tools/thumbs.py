"""批量渲染 GLB 缩略图，用于判断模型内容与减面质量。

用法:
  & "...\blender.exe" -b --factory-startup -P tools\thumbs.py -- <文件夹> <输出前缀>
"""
import os
import sys

import bpy
from mathutils import Vector


def args():
    raw = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(raw) < 2:
        raise SystemExit("需要 <文件夹> <输出目录>")
    return raw[0], raw[1]


def setup(res=460):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_shadows = True


def frame(targets):
    pts = []
    for o in targets:
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    center = sum(pts, Vector((0, 0, 0))) / len(pts)
    size = max(max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3))
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 62
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    d = Vector((0.5, -1.0, 0.30)).normalized()
    cam.location = center + d * (size * 2.0)
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


def main():
    src_dir, out_dir = args()
    os.makedirs(out_dir, exist_ok=True)
    files = sorted(f for f in os.listdir(src_dir) if f.lower().endswith(".glb"))
    for f in files:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(src_dir, f))
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        tris = 0
        for o in meshes:
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
        setup()
        frame(meshes)
        stem = os.path.splitext(f)[0]
        # 不用短名截断，否则同前缀的多件会互相覆盖
        if len(stem) > 48:
            stem = stem[:48]
        path = os.path.join(out_dir, "thumb-%s.png" % stem)
        k = 2
        while os.path.exists(path):
            path = os.path.join(out_dir, "thumb-%s_%d.png" % (stem, k))
            k += 1
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print("THUMB %-16s tris=%-9d meshes=%d -> %s" % (stem, tris, len(meshes), path))


try:
    main()
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    print("THUMB_ERROR: %r" % (e,))
    sys.exit(4)
