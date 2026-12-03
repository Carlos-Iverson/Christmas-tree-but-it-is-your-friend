"""
按真实比例渲染所有挂饰：同一场景、同一条悬挂线、旁边放一米高(树高1.0)的参考条。
用来检查"造型比例"是否合理，而不是每件单独取景。

用法:
  & "...\blender.exe" -b --factory-startup -P tools\render_scale_sheet.py -- `
      <挂饰目录> <输出png>
"""
import os
import sys

import bpy
from mathutils import Vector


def args():
    raw = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(raw) < 2:
        raise SystemExit("需要 <挂饰目录> <输出png>")
    return raw[0], raw[1]


def bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def main():
    folder, out = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = 2400
    sc.render.resolution_y = 1800
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_shadows = True

    files = sorted(f for f in os.listdir(folder) if f.lower().endswith(".glb"))
    placed = []
    cursor = 0.06

    # 左侧：树高 1.0 的参考条（cube size=1 已是 1x1x1，z 不再乘 0.5）
    bpy.ops.mesh.primitive_cube_add(size=1)
    bar = bpy.context.active_object
    bar.scale = (0.006, 0.006, 1.0)
    bar.location = (0.0, 0.0, -0.5)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mat = bpy.data.materials.new("bar")
    mat.diffuse_color = (0.45, 0.45, 0.45, 1)
    bar.data.materials.append(mat)
    cursor = 0.05

    for f in files:
        bpy.ops.import_scene.gltf(filepath=os.path.join(folder, f))
        meshes = [o for o in bpy.context.scene.objects
                  if o.type == "MESH" and o is not bar]
        if not meshes:
            continue
        # 只要最新导入的这批（bar 除外，且不在本次导入集合里）
        new = [o for o in meshes if o not in placed]
        obj = new[-1] if new else meshes[-1]
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        mn, mx = bbox(obj)
        w = mx.x - mn.x
        cx = cursor + w / 2.0
        obj.location.x += cx - (mn.x + mx.x) / 2.0
        obj.location.y += -(mn.y + mx.y) / 2.0
        obj.location.z += -mx.z            # 顶面对齐 z=0 悬挂线
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        placed.append(obj)
        print("PLACED %-22s size=%.3f x=%.3f..%.3f" % (f, max(mx.x - mn.x, mx.z - mn.z), cx - w / 2, cx + w / 2))
        cursor += w + 0.045

    total_w = cursor + 0.03

    # 悬挂横线（z=0）：让"所有挂饰都吊在同一条线上"这件事可读
    bpy.ops.mesh.primitive_cube_add(size=1)
    wire = bpy.context.active_object
    wire.scale = (total_w / 2.0 + 0.02, 0.004, 0.0022)
    wire.location = (total_w / 2.0, 0.0, 0.0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    wmat = bpy.data.materials.new("wire")
    wmat.diffuse_color = (0.55, 0.50, 0.36, 1)
    wire.data.materials.append(wmat)

    # 正交相机，front view（沿 +Y 看，Z 向上）
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    w_px, h_px = sc.render.resolution_x, sc.render.resolution_y
    cam_data.ortho_scale = max(total_w * 1.05, 1.28 * w_px / h_px)
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = (total_w / 2.0, -4.0, -0.46)
    cam.rotation_euler = (1.5708, 0, 0)
    sc.camera = cam

    world = bpy.data.worlds[0] if bpy.data.worlds else bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.10, 0.13, 0.11, 1)

    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print("SHEET %s total_w=%.3f" % (out, total_w))


try:
    main()
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    print("SHEET_ERROR: %r" % (e,))
    sys.exit(4)
