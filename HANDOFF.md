# TREE ME · 交接说明（HANDOFF）

给接手的人/AI：这是一份当前状态的快照，先说清楚它是什么、怎么跑、卡在哪。

## 这是什么

一个手机优先的圣诞树网页玩具：上传一张照片 → 变成低多边形小脸 → 贴到一棵 3D 树的头上 → 挑挂饰挂上去 → 切动作看它晃。

**纯静态站**：没有构建步骤、没有框架、没有 CDN 依赖。全部 `index.html` + 原生 JS + 本地 Three.js。

## 怎么跑

```powershell
cd <本目录>
python -m http.server 8099
```

打开 `http://127.0.0.1:8099`。

⚠️ **不能双击 index.html**：用了 ES modules + importmap + fetch 加载 GLB，`file://` 会被浏览器安全策略拦掉。

## 技术栈

- Three.js（本地 `js/vendor/`，module 版）+ GLTFLoader + OrbitControls
- 无打包工具：`js/tree3d-main.js` 是 ES module，其余是 classic script（挂全局）
- 状态存 `localStorage['tree-me-v2']`
- 资源：`assets/xmastree.glb`（树，15,446 面 / 78 骨骼 / 6 条 Mixamo 动作）、`assets/ornaments/*.glb`（13 件挂饰，每件 400–1,200 面、1 材质、512 贴图）

## 文件职责

| 文件 | 作用 |
|---|---|
| `index.html` | 舞台 + 脸部/身份/玩法弹窗 + 装饰台（挂饰/背景/动作） |
| `js/tree3d-main.js` | **核心**。Three.js 场景、GLB 装载、AnimationMixer、实时人脸贴图、挂饰物理与碰撞、交互（转树/拖挂饰/点掉） |
| `js/app-main.js` | 状态与持久化、主题、动作分发、人脸裁切与搞笑脸管线、雪花、toast、音效 |
| `js/catalog.js` | 13 件挂饰图鉴（id / 名称 / 缩略图） |
| `js/face.js` | 纯 Canvas 2D 图像处理（裁切/五官形变/低多边形量化）——产出的是 3D 贴图，不是 2D 渲染 |
| `js/sound.js` | 全程序化 WebAudio 音效，无音频文件 |
| `tools/` | Blender 无头脚本（减面、烘焙碰撞、渲染对照图）与资产检查器 |
| `worker/` | Cloudflare Worker + D1 快照接口（**当前客户端不调用**，分享功能待重建） |

## 关键设计（踩过坑才定下来的）

### 1. 挂点

从树体外侧向中轴打射线，取树叶表面命中点；锚点绑到最近的脊柱骨（`Hip / Spine01 / Spine02`），所以跟着动画走。

侧边推外推方向必须用**命中面法线**，不能用"从树中轴向外"——射线打在突出的手臂上时，径向会把手挂点推到空中，挂饰就飞在半空了。

### 2. 物理：球面约束摆（代号 E）

位置永远严格落在"以挂点为球心、绳长为半径"的球面上：

```
pos += 意图位移（含重力）
约束迭代 4 次：绳长投影 → 55° 摆幅限幅 → SDF 推出（沿切向）
prev = pos_after_solve − 意图位移      ← 关键
```

**最后一行是抗抖的关键**：Verlet 的隐含速度是 `pos − prev`，如果约束修正不扣掉，就会「推出去 → 弹回来 → 再推」地来回跳。实测修正后静置帧间位移 0.0003（树高 0.03%）。

单帧位移上限取绳长的 35%，防止异常速度放大。

### 3. 碰撞：按骨骼分段的 SDF（代号 C）

`assets/xmastree-sdf-bones.bin`（188 KB）由 `tools/bake_sdf_bones.py` 生成：树按高度切 3 段，每段用对应脊柱骨的**局部空间**烘焙 40³ 的符号距离场。

- 形状精度来自 SDF（能表达层与层之间的凹陷）
- 跟随形变来自骨骼（几何刚性绑在骨骼上，把查询点变换到骨骼空间即可）
- 运行时零射线，三线性查表 + 梯度

**试过但失败的**：轴心球碰撞体（等于把树当旋转实体，倾角 63–72°）、单张全局 SDF（形状准但静止姿态烘焙，动画时穿模）、径向硬推（和绳长约束互相打架，穿透 −0.077）。

### 4. 接触判定

`CONTACT = 0.25`：允许包围球和叶子重叠掉 75% 半径。要求中心离叶面 ≥ 整个包围球半径，等于把挂饰举起来，实测把倾角顶到 57–85°。

## 当前状态

已完成：3D 树 + 6 动作 + 实时人脸、13 件挂饰的选择/挂载/拖动换位/点击取下、持久化、碰撞与抗抖。

实测指标：
- 静置帧间位移 0.0003，挂上瞬间跳变 0.0051
- 静置倾角 0–41°，间隙 ≥ 0
- 剧烈甩动最大穿透 −0.0077（0.8% 树高）
- 绳长拉伸恒为 1.000（结构上不可能飞出去）
- console 0 错误

## 已知问题

1. **部分挂饰会被叶子遮挡**——环绕布置 + 锥形树冠的必然结果，转树能看到。
2. **倾角 0–41°**：锥面上挂点垂直下垂在几何上必然落进树体，只能选"外推挂点（绳子微浮）"或"外倾"。现在两者折中。
3. **挂饰碰撞体是简化的 3 个 SDF**，快速动作下仍有 0.8% 树高的接触重叠。
4. **分享/贺卡未做**：原来的 2D 实现已删除，需要用 WebGL 快照重建；`worker/index.js` 里指向 `view.html` 的路径已失效。
5. 摇晃/方向传感器未接：`window.tree3dOrnaments.wind(x,y,z)` 已就位，缺输入源。

## 可调参数（都在 `js/tree3d-main.js`）

| 参数 | 默认 | 含义 |
|---|---|---|
| `MAX_TILT_COS` | 55° | 绳子与竖直方向的最大夹角 |
| `CONTACT` | 0.25 | 接触判定允许的重叠比例，越大越贴合但倾角越大 |
| `ropeLen` | `0.020 + 尺寸 × 0.55` | 绳长。注意：**绳长几乎不改变倾角**（倾角 ≈ atan(表面坡度)），加长反而垂得更深 |
| 单帧位移上限 | `ropeLen × 0.35` | 抗抖 |
| 约束迭代次数 | 4 | 越多越稳，越贵 |

## 调试接口

带 `?debug=1` 打开后：

```js
__TREE_ME__.addOrnament('bell')      // 挂一件
__TREE_ME__.undoOrnament()
__TREE_ME__.clearAllOrnaments()
__TREE_ME__.ornaments()              // 当前挂饰 + 锚点
tree3dOrnaments.penetration()        // 每件的间隙（负值=穿进树里）
tree3dOrnaments.anchors()            // 挂点池
tree3dOrnaments.wind(x, y, z)        // 施加冲量
```

## 工具链（可选）

- `tools/bake_sdf_bones.py` — 重烘碰撞 SDF（Blender 4.3 无头，2 秒）
- `tools/shrink_ornament.py` — 高模减面流水线（Tripo 直出的百万面模型 → 400–1,200 面）
- `tools/check_ornament.py` — 挂饰预算检查器（面数/材质/贴图/尺寸/挂点）
- `tools/render_scale_sheet.py` — 按真实比例渲染所有挂饰对照图

全部用 `blender.exe -b --factory-startup -P <script>` 运行；Python 侧无第三方依赖。

## 新增资产与入口（v100）

| 文件 | 作用 |
|---|---|
| `assets/xmastree-actions.glb` | 追加动作（CanCan / SillyDance / Greeting / StandPose），只含骨架+动画 |
| `assets/backgrounds/night.jpg` `room.jpg` | 内置照片背景（1920 宽） |
| `tools/retarget_actions.py` | Mixamo FBX → 树骨架的重定向烘焙脚本（世界空间 + 每骨骼静止补偿） |
| `tools/bake_extra_actions.py` | 上一版（直接复制 local，**有 bug，勿用**，保留作对照） |

调试与调试接口：
- `window.tree3dMain.snapshot(w,h)` → PNG dataURL
- `window.tree3dMain.clips` → 已注册的动画 clip 表
- `window.__extraActions` → 追加动作数量
- `window.TREE_SWAY.scale` → 根部摇摆强度（0 关闭 / 1 全开）
- `window.TREE_PHYS` → 物理参数（g / dampExp / maxSpeed / spinScale）

## v110 补充

- 挂饰总数 18，其中 5 件是人像（`FACE_OUT`），预算单独放宽到 6000 面 / 1024 贴图。
- 处理人像类素材时先看原始贴图尺寸：**Tripo 默认 1024，`--max-tex` 超过源尺寸无效**。
- 加面数对观感提升有限（3000 面后到 10000 面几乎无差别），先确认贴图分辨率再决定面数。
- 人像朝向：`FACE_OUT` + 径向基向量；别用 `TMP_UP`（被绳管几何当作常量参考轴）。
