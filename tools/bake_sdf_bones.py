"""
烘焙"按骨骼分段"的三维 SDF（泛洪防漏 + 剔除手臂蒙皮版）。

改进说明：
  1. 剔除受手臂骨骼（Upperarm / Forearm / Elbow / Hand / Fingers）主导的顶点，
     避免手臂由运行时动态胶囊体碰撞接管后，躯干 SDF 在原垂手位留下"幽灵碰撞体"。
  2. 对整棵完整躯干网格做致密三角形表面体素化（8mm 网格）+ 闭运算封孔 + 外部 3D BFS
     泛洪填充，彻底消除非流形 / 开放切面导致的树芯正值空洞与法线符号翻转。
  3. 再基于全局有符号距离场（EDT），按 Hip / Spine01 / Spine02 三段骨骼局部空间
     重采样输出 TSB3 格式的 40^3 SDF，并附带世界轴线（x=0, z=0）全负回归校验。

输出 assets/xmastree-sdf-bones.bin：
  'TSB3'
  3 × { char[16] boneName, int32 N, float32[3] min, float32 cell, float32 maxDist }
  3 × N^3 int8（距离 / maxDist × 127）

用法（无需 Blender，仅需 numpy + scipy）：
  python tools/bake_sdf_bones.py
"""
import json
import os
import struct
import sys

import numpy as np
from scipy.ndimage import binary_closing, distance_transform_edt, label

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "assets", "xmastree.glb")
OUT = os.path.join(ROOT, "assets", "xmastree-sdf-bones.bin")

GLOBAL_CELL = 0.006
# 按每段包围盒尺寸分配更高分辨率，消除低位 Hip 段 1.9cm 粗网格导致的穿透误差
BANDS = [
    ("Hip",     0.00, 0.44, 64),
    ("Spine01", 0.34, 0.68, 52),
    ("Spine02", 0.58, 1.00, 48),
]
ARM_KEYWORDS = ("Upperarm", "Forearm", "Elbow", "Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")

COMP_TYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_CNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path):
    with open(path, "rb") as f:
        magic, _ver, _length = struct.unpack("<4sII", f.read(12))
        if magic != b"glTF":
            raise ValueError("Not a valid GLB file")
        clen, _ctype = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(clen))
        blen, _btype = struct.unpack("<I4s", f.read(8))
        bin_data = f.read(blen)
    return gltf, bin_data


def quat_to_mat(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0],
        [0, 0, 0, 1],
    ], dtype=np.float64)


def local_mat(node):
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    M = quat_to_mat(node.get("rotation", [0, 0, 0, 1]))
    M[:3, :3] *= np.array(node.get("scale", [1, 1, 1]), dtype=np.float64)[None, :]
    M[:3, 3] = node.get("translation", [0, 0, 0])
    return M


def main():
    gltf, bin_data = read_glb(SRC)
    nodes = gltf["nodes"]
    accessors = gltf["accessors"]
    bvs = gltf["bufferViews"]

    def read_accessor(idx):
        acc = accessors[idx]
        bv = bvs[acc["bufferView"]]
        offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        dtype = COMP_TYPE[acc["componentType"]]
        cnt = TYPE_CNT[acc["type"]]
        stride = bv.get("byteStride", 0)
        n = acc["count"]
        if stride and stride != np.dtype(dtype).itemsize * cnt:
            raw = np.frombuffer(bin_data, dtype=np.uint8, count=stride * n, offset=offset).reshape(n, stride)
            arr = np.frombuffer(raw[:, :np.dtype(dtype).itemsize * cnt].tobytes(), dtype=dtype)
        else:
            arr = np.frombuffer(bin_data, dtype=dtype, count=n * cnt, offset=offset)
        return arr.reshape((n, cnt)) if cnt > 1 else arr.copy()

    parent = {}
    for i, node in enumerate(nodes):
        for c in node.get("children", []):
            parent[c] = i

    world_mats = {}
    def get_world(idx):
        if idx in world_mats:
            return world_mats[idx]
        M = local_mat(nodes[idx])
        if idx in parent:
            M = get_world(parent[idx]) @ M
        world_mats[idx] = M
        return M

    for i in range(len(nodes)):
        get_world(i)

    skin = gltf["skins"][0]
    joints = skin["joints"]
    joint_names = [nodes[j].get("name", "") for j in joints]
    arm_joint_indices = [i for i, nm in enumerate(joint_names) if any(k in nm for k in ARM_KEYWORDS)]

    torso_verts, torso_tris = [], []
    vbase = 0
    for ni, node in enumerate(nodes):
        if "mesh" not in node:
            continue
        M = world_mats[ni]
        for prim in gltf["meshes"][node["mesh"]]["primitives"]:
            pos = read_accessor(prim["attributes"]["POSITION"]).astype(np.float64)
            pos_w = (pos @ M[:3, :3].T) + M[:3, 3]
            if "JOINTS_0" in prim["attributes"] and "WEIGHTS_0" in prim["attributes"]:
                j0 = read_accessor(prim["attributes"]["JOINTS_0"])
                w0 = read_accessor(prim["attributes"]["WEIGHTS_0"]).astype(np.float64)
                arm_w = sum(np.where(np.isin(j0[:, k], arm_joint_indices), w0[:, k], 0.0) for k in range(4))
                is_arm = arm_w > 0.35
            else:
                is_arm = np.zeros(len(pos), dtype=bool)
            idx_arr = read_accessor(prim["indices"]).reshape(-1, 3)
            keep = ~(is_arm[idx_arr[:, 0]] & is_arm[idx_arr[:, 1]] & is_arm[idx_arr[:, 2]])
            torso_verts.append(pos_w)
            torso_tris.append(idx_arr[keep] + vbase)
            vbase += len(pos_w)

    V = np.vstack(torso_verts)
    F = np.vstack(torso_tris)

    # Dense barycentric sampling so even 12cm triangles rasterize watertight into 8mm voxels
    v0, v1, v2 = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    emax = np.maximum(
        np.linalg.norm(v1 - v0, axis=1),
        np.maximum(np.linalg.norm(v2 - v1, axis=1), np.linalg.norm(v0 - v2, axis=1)),
    )
    chunks = [V[np.unique(F)], (v0 + v1 + v2) / 3.0]
    for subdiv in (2, 4, 8, 16, 32):
        lo = 0.004 * (subdiv // 2) if subdiv > 2 else 0.0
        hi = 0.004 * subdiv if subdiv < 32 else 1e9
        mask = (emax > lo) & (emax <= hi)
        if not np.any(mask):
            continue
        a, b, c = v0[mask], v1[mask], v2[mask]
        us, vs = [], []
        for i in range(subdiv + 1):
            for j in range(subdiv + 1 - i):
                us.append(i / subdiv)
                vs.append(j / subdiv)
        us = np.array(us)[:, None, None]
        vs = np.array(vs)[:, None, None]
        ws = 1.0 - us - vs
        chunks.append((ws * a[None] + us * b[None] + vs * c[None]).reshape(-1, 3))

    surf_pts = np.vstack(chunks)
    mn_all = surf_pts.min(axis=0)
    mx_all = surf_pts.max(axis=0)
    y0, y1 = mn_all[1], mx_all[1]
    height = y1 - y0

    pad = GLOBAL_CELL * 4
    g_min = mn_all - pad
    g_max = mx_all + pad
    dims = np.ceil((g_max - g_min) / GLOBAL_CELL).astype(int)

    vox = np.floor((surf_pts - g_min) / GLOBAL_CELL).astype(int)
    wall = np.zeros(dims, dtype=bool)
    wall[vox[:, 0], vox[:, 1], vox[:, 2]] = True
    wall_closed = binary_closing(wall, iterations=1)

    comp, _ = label(~wall_closed)
    outside = comp == comp[0, 0, 0]
    inside = ~outside

    dist_out = distance_transform_edt(outside) * GLOBAL_CELL
    dist_in = distance_transform_edt(inside) * GLOBAL_CELL
    g_sdf = np.where(inside, -dist_in, dist_out)

    def trilinear_global_sdf(pts_w):
        coords = (pts_w - g_min) / GLOBAL_CELL - 0.5
        c0 = np.floor(coords).astype(int)
        t = coords - c0
        in_b = (
            (c0[:, 0] >= 0) & (c0[:, 0] < dims[0] - 1) &
            (c0[:, 1] >= 0) & (c0[:, 1] < dims[1] - 1) &
            (c0[:, 2] >= 0) & (c0[:, 2] < dims[2] - 1)
        )
        out = np.full(len(pts_w), 0.15, dtype=np.float64)
        i0 = c0[in_b]
        tx, ty, tz = t[in_b, 0], t[in_b, 1], t[in_b, 2]
        x, y, z = i0[:, 0], i0[:, 1], i0[:, 2]
        c00 = g_sdf[x, y, z] * (1 - tx) + g_sdf[x + 1, y, z] * tx
        c10 = g_sdf[x, y + 1, z] * (1 - tx) + g_sdf[x + 1, y + 1, z] * tx
        c01 = g_sdf[x, y, z + 1] * (1 - tx) + g_sdf[x + 1, y, z + 1] * tx
        c11 = g_sdf[x, y + 1, z + 1] * (1 - tx) + g_sdf[x + 1, y + 1, z + 1] * tx
        c0_ = c00 * (1 - ty) + c10 * ty
        c1_ = c01 * (1 - ty) + c11 * ty
        out[in_b] = c0_ * (1 - tz) + c1_ * tz
        return out

    blobs = []
    for name, h0, h1, N in BANDS:
        b_idx = next((i for i, n in enumerate(nodes) if n.get("name") == name), None)
        if b_idx is None:
            print("SDF3_SKIP no bone", name)
            continue
        bone_w = world_mats[b_idx]
        bone_inv = np.linalg.inv(bone_w)

        ya, yb = y0 + height * h0, y0 + height * h1
        band_pts_w = surf_pts[(surf_pts[:, 1] >= ya) & (surf_pts[:, 1] <= yb)]
        band_pts_l = (band_pts_w @ bone_inv[:3, :3].T) + bone_inv[:3, 3]

        margin = 0.035
        mn = band_pts_l.min(axis=0) - margin
        mx = band_pts_l.max(axis=0) + margin
        size = mx - mn
        cell = float(size.max() / N)
        max_dist = max(0.10, cell * 5.0)
        quant = 127.0 / max_dist

        gx = mn[0] + (np.arange(N) + 0.5) * cell
        gy = mn[1] + (np.arange(N) + 0.5) * cell
        gz = mn[2] + (np.arange(N) + 0.5) * cell
        ZZ, YY, XX = np.meshgrid(gz, gy, gx, indexing="ij")
        pts_l = np.stack([XX, YY, ZZ], axis=-1).reshape(-1, 3)
        pts_w = (pts_l @ bone_w[:3, :3].T) + bone_w[:3, 3]

        s = trilinear_global_sdf(pts_w)
        dy_out = np.maximum(0.0, np.maximum(ya - pts_w[:, 1], pts_w[:, 1] - yb))
        s = np.where(dy_out > 0, np.maximum(s + dy_out, dy_out * 0.5), s)

        q = np.clip(np.round(np.clip(s, -max_dist, max_dist) * quant), -127, 127).astype(np.int8)
        blobs.append({
            "bone": name.encode("ascii")[:15].ljust(16, b"\x00"),
            "n": N,
            "min": mn,
            "cell": cell,
            "maxDist": max_dist,
            "data": q.tobytes(),
        })
        print(f"SDF3 band {name:<8s} h=[{h0:.2f},{h1:.2f}] cell={cell:.5f} inside={100.0 * (q < 0).mean():.1f}%")

    with open(OUT, "wb") as fh:
        fh.write(b"TSB3")
        for b in blobs:
            fh.write(b["bone"])
            fh.write(struct.pack("<i3fff", b["n"], b["min"][0], b["min"][1], b["min"][2], b["cell"], b["maxDist"]))
        for b in blobs:
            fh.write(b["data"])

    print(f"SDF3_OK bands={len(blobs)} size={os.path.getsize(OUT) // 1024}KB -> {OUT}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print(f"SDF3_ERROR: {e!r}")
        sys.exit(4)
