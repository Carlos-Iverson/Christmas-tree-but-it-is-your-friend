"""
把 Mixamo FBX 动画重定向烘焙到 xmastree 的骨架上，导出为独立的 actions GLB。
用法: blender -b --factory-startup -P bake_extra_actions.py
"""
import bpy
import os
import sys

ROOT = r"D:\ds_workspace\tree-me"
TREE = os.path.join(ROOT, "assets", "xmastree.glb")
OUT = os.path.join(ROOT, "assets", "xmastree-actions.glb")

FBXS = [
    ("CanCan", r"C:\Users\L1530\Downloads\Can Can.fbx"),
    ("SillyDance", r"C:\Users\L1530\Downloads\Silly Dancing.fbx"),
    ("StandPose", r"C:\Users\L1530\Downloads\Female Standing Pose.fbx"),
    ("Greeting", r"C:\Users\L1530\Downloads\Standing Greeting.fbx"),
]

# Mixamo 标准骨骼名 -> 这棵树的骨骼名
MAP = {
    "Hips": "Hip",
    "Spine": "Waist",
    "Spine1": "Spine01",
    "Spine2": "Spine02",
    "Neck": "NeckTwist01",
    "Head": "Head",
    "LeftShoulder": "L_Clavicle",
    "LeftArm": "L_Upperarm",
    "LeftForeArm": "L_Forearm",
    "LeftHand": "L_Hand",
    "LeftUpLeg": "L_Thigh",
    "LeftLeg": "L_Calf",
    "LeftFoot": "L_Foot",
    "LeftToeBase": "L_ToeBase",
    "RightShoulder": "R_Clavicle",
    "RightArm": "R_Upperarm",
    "RightForeArm": "R_Forearm",
    "RightHand": "R_Hand",
    "RightUpLeg": "R_Thigh",
    "RightLeg": "R_Calf",
    "RightFoot": "R_Foot",
    "RightToeBase": "R_ToeBase",
}
for side, pre in (("Left", "L"), ("Right", "R")):
    for src, dst in (("Index", "Index"), ("Middle", "Mid"), ("Ring", "Ring"), ("Pinky", "Pinky"), ("Thumb", "Thumb")):
        for i in (1, 2, 3):   # Mixamo 有 4 节，树只有 3 节
            MAP[f"{side}Hand{src}{i}"] = f"{pre}_{dst}{i}"


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=TREE)
    arm_a = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    print("TREE armature:", arm_a.name, "bones", len(arm_a.pose.bones))

    # 只保留骨架，导出文件才小
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)

    scene = bpy.context.scene

    for name, path in FBXS:
        if not os.path.exists(path):
            print("MISS", path)
            continue
        before = set(bpy.data.objects.keys())
        bpy.ops.import_scene.fbx(filepath=path)
        new_objs = [bpy.data.objects[k] for k in list(bpy.data.objects.keys()) if k not in before]
        arm_b = next(o for o in new_objs if o.type == "ARMATURE")
        act_b = arm_b.animation_data.action if arm_b.animation_data else None
        if not act_b:
            acts = [a for a in bpy.data.actions if a.users and a.name.startswith(arm_b.name)]
            act_b = acts[0] if acts else None
        f0, f1 = [int(round(x)) for x in act_b.frame_range]
        print(f"BAKE {name}: frames {f0}-{f1}, bones {len(arm_b.pose.bones)}")

        act = bpy.data.actions.new(f"{name}_Armature")
        act.use_fake_user = True
        arm_a.animation_data_create()
        arm_a.animation_data.action = act

        pairs = []
        for b_src, b_dst in MAP.items():
            pb_b = arm_b.pose.bones.get("mixamorig:" + b_src) or arm_b.pose.bones.get(b_src)
            pb_a = arm_a.pose.bones.get(b_dst)
            if pb_b and pb_a:
                pb_a.rotation_mode = "QUATERNION"
                pairs.append((pb_a, pb_b))
        print(f"  mapped bones: {len(pairs)}")

        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            for pb_a, pb_b in pairs:
                pb_a.rotation_quaternion = pb_b.rotation_quaternion.copy()
                pb_a.keyframe_insert("rotation_quaternion", frame=f, group=pb_a.name)

        # 推入 NLA，glTF 导出时才会被识别成一个独立动画
        arm_a.animation_data.action = None
        track = arm_a.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, int(f0), act)
        strip.name = name

        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        print(f"  done {name}")

    # 只保留这次新烘的 4 段，其余（原 6 段 + FBX 残留）全部删掉，
    # 否则导出的 GLB 会多带 10 段无用动画，体积翻倍。
    keep = {f"{n}_Armature" for n, _ in FBXS}
    for tr in list(arm_a.animation_data.nla_tracks):
        if not any(s.action and s.action.name in keep for s in tr.strips):
            arm_a.animation_data.nla_tracks.remove(tr)
    for a in list(bpy.data.actions):
        if a.name not in keep:
            bpy.data.actions.remove(a)

    bpy.ops.object.select_all(action="DESELECT")
    arm_a.select_set(True)
    bpy.context.view_layer.objects.active = arm_a

    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_nla_strips=True,
        export_apply=False,
        export_yup=True,
    )
    print("EXPORTED", OUT, os.path.getsize(OUT) // 1024, "KB")
    for a in bpy.data.actions:
        print("ACTION", a.name, int(a.frame_range[0]), int(a.frame_range[1]))


main()
