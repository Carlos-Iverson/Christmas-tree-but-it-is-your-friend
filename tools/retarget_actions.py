"""
把 Mixamo FBX 动画重定向到 xmastree 骨架（世界空间 + 静止姿态补偿）。

与 v1 的区别：v1 直接复制 local 四元数，前提是两套骨架绑定姿态一致；
实际上不一致（树的骨骼朝向不同），所以姿势全歪。这里改成：
  1. 用参考骨（Hip）在静止姿态下求一个全局朝向补偿 F = R_target_rest * R_source_rest⁻¹
  2. 每一帧把源骨骼的**骨架空间矩阵**乘上 F，直接赋给目标骨骼的 pose matrix
  3. 只保留旋转（清掉 location/scale），逐帧打关键帧

用法: blender -b --factory-startup -P retarget_actions.py
"""
import bpy
import os
from mathutils import Matrix, Quaternion

ROOT = r"D:\ds_workspace\tree-me"
TREE = os.path.join(ROOT, "assets", "xmastree.glb")
OUT = os.path.join(ROOT, "assets", "xmastree-actions.glb")

FBXS = [
    ("CanCan", r"C:\Users\L1530\Downloads\Can Can.fbx"),
    ("SillyDance", r"C:\Users\L1530\Downloads\Silly Dancing.fbx"),
    ("StandPose", r"C:\Users\L1530\Downloads\Female Standing Pose.fbx"),
    ("Greeting", r"C:\Users\L1530\Downloads\Standing Greeting.fbx"),
]

# Mixamo 标准骨骼名 -> 树的骨骼名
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
        for i in (1, 2, 3):
            MAP[f"{side}Hand{src}{i}"] = f"{pre}_{dst}{i}"


def hierarchy_order(arm):
    """父骨在前，子骨在后 —— 赋值 pose matrix 时必须按这个顺序"""
    order = []

    def walk(bone):
        order.append(bone.name)
        for c in bone.children:
            walk(c)

    for b in arm.data.bones:
        if b.parent is None:
            walk(b)
    return [n for n in order if n in arm.pose.bones.keys()]


def rest_rot(arm, bone_name):
    """骨骼在骨架空间里的静止旋转（含父级累计）"""
    return arm.data.bones[bone_name].matrix_local.to_quaternion()


def find_src_bone(arm_b, short_name):
    """Mixamo 骨骼带 mixamorig: 前缀，按短名找真实名"""
    for b in arm_b.data.bones:
        if b.name.split(":")[-1] == short_name:
            return b.name
    return None


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=TREE)
    arm_a = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    print("TREE armature:", arm_a.name, "bones", len(arm_a.pose.bones))
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)

    order_a = hierarchy_order(arm_a)
    scene = bpy.context.scene

    # 参考骨：用 Hips 求全局朝向补偿（两套骨架都正立，这个补偿是常数）
    q_a_ref = rest_rot(arm_a, "Hip")

    for name, path in FBXS:
        if not os.path.exists(path):
            print("MISS", path)
            continue
        before = set(bpy.data.objects.keys())
        bpy.ops.import_scene.fbx(filepath=path)
        new_objs = [bpy.data.objects[k] for k in list(bpy.data.objects.keys()) if k not in before]
        arm_b = next(o for o in new_objs if o.type == "ARMATURE")

        # 源骨架名字带 mixamorig: 前缀，建索引
        src_index = {}
        for pb in arm_b.pose.bones:
            key = pb.name.split(":")[-1]
            src_index[key] = pb

        q_b_ref = rest_rot(arm_b, find_src_bone(arm_b, "Hips"))
        F = q_a_ref @ q_b_ref.inverted()   # 仅用于日志参考，不参与计算

        # Mixamo FBX 的骨架物体通常带 X=+90° 旋转（还可能 0.01 缩放），
        # 而树骨架是单位变换 —— pose matrix 各自在"骨架空间"里，
        # 所以必须把源骨骼的旋转差共轭变换到目标骨架空间，否则轴向错位。
        q_b2a = arm_a.matrix_world.to_quaternion().inverted() @ arm_b.matrix_world.to_quaternion()
        print("  q_b2a angle", round(q_b2a.angle, 3), "rad")

        act_b = arm_b.animation_data.action if arm_b.animation_data else None
        f0, f1 = [int(round(x)) for x in act_b.frame_range]
        print(f"BAKE {name}: {f0}-{f1}, rest-delta(ref) {F.angle:.3f} rad")

        act = bpy.data.actions.new(f"{name}_Armature")
        act.use_fake_user = True
        arm_a.animation_data_create()
        arm_a.animation_data.action = act

        # 目标骨骼 → (源 pose bone, 源静止旋转, 目标静止旋转)
        # 逐骨骼补偿：W_target = W_source * R_source^-1 * R_target
        src_rest_names = {}
        for b in arm_b.data.bones:
            src_rest_names[b.name.split(":")[-1]] = b.name

        pairs = []
        for b_dst in order_a:
            for b_src, dst in MAP.items():
                if dst == b_dst and b_src in src_index:
                    rs = arm_b.data.bones[src_rest_names[b_src]].matrix_local.to_quaternion()
                    rt = arm_a.data.bones[b_dst].matrix_local.to_quaternion()
                    pairs.append((b_dst, src_index[b_src], rs, rt))
                    break
        print("  pairs", len(pairs))

        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            for b_dst, pb_src, rs, rt in pairs:
                pb_dst = arm_a.pose.bones[b_dst]
                w_s = pb_src.matrix.to_quaternion()
                # 源骨骼相对自己静止姿态的旋转差 → 共轭到目标骨架空间 → 叠加到目标静止姿态
                delta_a = q_b2a @ (w_s @ rs.inverted()) @ q_b2a.inverted()
                w_des = delta_a @ rt
                pb_dst.matrix = Matrix.Translation(pb_dst.head.copy()) @ w_des.to_matrix().to_4x4()
                pb_dst.location = (0.0, 0.0, 0.0)
                pb_dst.scale = (1.0, 1.0, 1.0)
                pb_dst.rotation_mode = "QUATERNION"
                # 关键：不刷新依赖图的话，下一级子骨会拿到未更新的父骨矩阵
                bpy.context.view_layer.update()
                pb_dst.keyframe_insert("rotation_quaternion", frame=f, group=b_dst)

        arm_a.animation_data.action = None
        track = arm_a.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, int(f0), act)
        strip.name = name

        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        print(f"  done {name}")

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
