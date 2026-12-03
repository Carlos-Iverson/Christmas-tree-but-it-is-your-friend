"""诊断：在哪一步丢掉了贴图。导出 3 个中间文件供 check_ornament 比对。"""
import os
import sys

import bpy

SRC = r"C:\Users\L1530\OneDrive\Desktop\挂饰模型\bell.glb"
OUT = r"D:\ds_workspace\tree-me\tools\_test"


def dump(tag):
    print("[%s] images=%d materials=%d" % (tag, len(bpy.data.images), len(bpy.data.materials)))
    for img in bpy.data.images:
        print("   img %-40s size=%s packed=%s type=%s" % (
            img.name[:40], tuple(img.size), bool(img.packed_file), img.type))
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            print("   mat %s (no nodes)" % mat.name)
            continue
        print("   mat %s nodes=%d" % (mat.name, len(mat.node_tree.nodes)))
        for n in mat.node_tree.nodes:
            print("      node %-22s type=%s" % (n.name[:22], n.type))
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            linked = [s.name for s in bsdf.inputs if s.is_linked]
            print("      bsdf linked inputs: %s" % linked)


def export(path):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True,
        export_animations=False, export_apply=True,
        export_skins=False, export_morph=False, export_image_format="AUTO")
    print("EXPORTED %s %dKB" % (os.path.basename(path), os.path.getsize(path) // 1024))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
dump("after import")

export(os.path.join(OUT, "diag-0-raw.glb"))

# 只做材质精简
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        continue
    for sock in list(bsdf.inputs):
        if sock.name in {"Base Color", "Alpha", "Roughness", "Metallic"}:
            continue
        if sock.is_linked:
            for link in list(sock.links):
                nt.links.remove(link)
    for node in list(nt.nodes):
        if node.type != "TEX_IMAGE":
            continue
        if not any(link.from_node is node for link in nt.links):
            nt.nodes.remove(node)
dump("after simplify")
export(os.path.join(OUT, "diag-1-simplified.glb"))

# 再降采样
for img in bpy.data.images:
    if img.size[0] and max(img.size) > 512:
        f = 512 / float(max(img.size))
        img.scale(int(img.size[0] * f), int(img.size[1] * f))
dump("after downscale")
export(os.path.join(OUT, "diag-2-downscaled.glb"))
print("DIAG_DONE")
