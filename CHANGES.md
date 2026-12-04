# TREE ME · 审美与交互重构版（v70 / v20）

## 一、视觉与审美全面重构
1. **全屏沉浸 3D 舞台 + 悬浮磨砂玻璃控制台（`index.html` / `css/style.css`）**
   - 移除厚重割裂的米黄不透明大底栏，让 3D 圣诞树与场景铺满整个视口。
   - 底部升级为紧凑悬浮毛玻璃 Dock（深松绿透光玻璃 + 1px 香槟金微光边框），高度压缩约 100px，把画面重心还给 3D 树；切换「画册（Paper）」浅色主题时自动翻转为暖奶油磨砂玻璃。
2. **背景氛围去廉价化**
   - 删除生硬的 CSS `clip-path` 三角松树、矩形假窗户和斜条纸带，改为极光松绿柔光星夜（雪夜）、壁炉暖金虚化光斑 bokeh（暖屋）、宣纸画册柔光网格（画册），三套主题联动 3D 场景主光/补光/轮廓光色温。
3. **顶栏极简化 & 树名一体化**
   - 左上角品牌胶囊直接展示并可点击编辑树名（`MY TREE`），去掉重复的「名字」悬浮按钮与底部挡树的铭牌；右上角保留「放一张脸」主按钮 + 音效/说明圆钮；底部提示在首次交互后自动淡出。
4. **磨砂玻璃 3D 挂饰卡片**
   - 13 件挂饰在后台通过独立离屏渲染器实时烘焙 224×224 透明底 3D 小图（柔和三点布光 + PMREM 环境反射，烘完自动释放离屏 WebGL 上下文），浮在深色微光玻璃卡片中。

## 二、交互观感与 3D 细节升级
1. **柔和暖金星芒落点 + 浮动毛玻璃拖放徽章**
   - 按住货架挂饰向上拖出即出现跟手毛玻璃浮动预览（抬高 44px 防手指遮挡），命中树体时泛起暖金光晕并切换提示「松手挂上」；3D 树表面同步显示呼吸脉动的暖金星芒光环（替代纯白硬圆点）。
   - 同时保留**轻点卡片快速挂上**，手机单手刷着玩和精准拖放两不误。
2. **复古红白棉质扭绳（UV 映射柔性软绳）**
   - 3 节动态圆管软绳补齐无缝闭合 UV，贴上带织物微阴影的浆果红 + 暖米白 45° 斜纹贴图（`repeat [1, 3.2]`），兼顾手工质感与柔性物理弯曲。
3. **沉稳软绳物理 + 补齐 `boneMap` 声明**
   - 显式声明 `const boneMap = {};`；采用 `g = -11.5`、`damp = exp(-1.15 * step)`、非对称绳链质量传递、Split Impulse 消抖、低速休眠、`MIN_CLEARANCE = 0.72`、4 段动态手臂胶囊体与 `45°` 初始挂点门槛（带 `bestFallback`）。

## 三、最新 Bug 修复（v71）
1. **修复跳舞时下半部挂饰不动/无物理效果**：
   - 根因：`xmastree.glb` 的 `Hip` 骨在所有舞蹈动画里旋转和位移幅度均为 `0`（完全静止），而树体下半部分（`y < 0.38`）实际由 `L_Thigh / R_Thigh / Waist` 蒙皮驱动。
   - 修复：新增 `boneForHit(hit, fallbackY)`，直接读取射线命中 `SkinnedMesh` 三角形的 `skinIndex` 与 `skinWeight`，将挂饰精准绑定到该处实际随舞蹈运动的骨骼（`L_Thigh / R_Thigh / Waist / Spine01 / Spine02` 等），并对旧存档里绑在 `Hip` 上的挂饰自动无感迁移到 `Waist`。
2. **新增挂饰之间的碰撞与弹性反弹物理（`resolveOrnamentPairs`）**：
   - 每帧对所有存活挂饰做两两球体碰撞检测，重叠时对称推开并保持绳长约束，相向运动时按 `restitution = 0.45` 交换法向动量，实现挂饰互相撞击弹开的物理效果。

## 四、高精度 SDF + 4× 子步进消抖（v72）
1. **重烘高精度分层 SDF（`tools/bake_sdf_bones.py` → `assets/xmastree-sdf-bones.bin`, 501 KB）**：
   - 全局泛洪分辨率提升至 `6mm`（原 `8mm`），三段分辨率升级为 `Hip: 64³`（`cell = 0.01184`，原 `0.01894`）、`Spine01: 52³`（`0.01290`）、`Spine02: 48³`（`0.01020`），从根源消除低位粗网格量化误差。
2. **4× 物理子步进（`SUBSTEPS = 4`）+ 渲染位置/朝向微颤死区（`js/tree3d-main.js`）**：
   - 每帧拆 4 个子步执行重力、绳链、Split Impulse 与挂饰互撞，压平大重力下的数值震荡；渲染端对低速 <0.8mm 微颤加死区和平滑跟随，彻底消除肉眼静置抖动。
3. **`MIN_CLEARANCE` 调优至 `0.80`**：在净空与倾角之间取平衡点。

## 五、精确蒙皮三角形重心绑定（v73）
- **根因**：检查 `xmastree.glb` 屁股后方（`z < -0.05, y < 0.42`）的 956 个顶点发现，**100% 都是 4 骨骼混合蒙皮**（`R_Thigh + L_Thigh + L_Clavicle + R_Clavicle` 各占 20–30%），单骨骼刚性绑定必然在跳舞时与实际变形表面脱节。
- **修复**：新增 `makeAnchorFromHit()` 与 `evalAnchorWorld()`，通过 Three.js 内置 `SkinnedMesh.getVertexPosition()` 实时计算命中三角形三个顶点的 4 骨骼精确蒙皮世界坐标，再用重心坐标 `(u, v, w)` 与实时面法线定位绳子起点——全树任意位置（包括屁股后方）挂点与动画变形 **0 毫米脱节**，同时向后兼容旧版 `localStorage` 存档。

---

## 定稿说明（v96）

以 Gemini v73（精确蒙皮三角形绑定）为基线，收尾时只并入以下经实测确认的改动：

| 改动 | 原因 / 实测依据 |
|---|---|
| `model.updateWorldMatrix(true,true)` → `model.updateMatrixWorld(true)`（5 处） | Three.js 里 `SkinnedMesh.updateMatrixWorld` 才会重算 `bindMatrixInverse`（three.core.js:24860-24866），`updateWorldMatrix` 不触发子类覆写，会导致 `getVertexPosition()` 用到上一帧的逆矩阵 |
| 落点定算 `makeAnchorFromHit()` 提前到 `await loadOrnProto()` 之前 | 异步加载的几毫秒里动画仍在推进，重心坐标会按旧姿态算，产生错位 |
| 删除 `resolveAnchor()` 里的 `Hip → Waist` 迁移 | 实测 `Waist` 与 `Hip` 位移相同（0.0170 vs 0.0171，同一刚性段），迁移是空转，且会提前 return 短路精确蒙皮绑定分支 |

保留的既有能力：64³ 高精度 SDF、4× 子步进、Split Impulse、挂饰互碰、按蒙皮权重 + 重心绑定、红白软绳、3D 货架缩略图、自动取景（`frameModel`）、根部摇摆（`window.TREE_SWAY.scale` 实时可调）。

最终实测（12 件挂饰 × 每动作 360 采样）：

| 动作 | 超标格点 | 平均间隙 |
|---|---|---|
| 猩猩 | 5.0% | −0.0002 |
| 甩头 | 2.5% | +0.0003 |
| 拳击舞 | 6.7% | −0.0003 |
| 秀肌 | 1.4% | +0.0025 |

静置抖动中位数 2.6mm（摇摆开启时）／关闭摇摆可降到 ~0.5mm；帧耗时 4.1ms。

---

## v100 变更（背景 / 动作 / 音效 / 贺卡 / 镜头）

### 1. 背景系统
- 内置照片背景：`assets/backgrounds/night.jpg`、`room.jpg`（1920 宽，JPEG q84）。
  `THEMES` 里每项加 `bg` 字段；`applyTheme()` 把图设成 CSS 变量 `--stage-photo`，
  并给 `.stage` 加 `has-photo-bg`（该 class 会关掉星星层/月亮/极光/纸网格等会打架的装饰）。
- 用户上传：主题面板「＋ 上传背景」→ `handleBgUpload()` 压到 1600 宽 JPEG 后存进
  `state.customBg`（localStorage），主题切到 `custom`。
- **坑**：CSS 变量里的 `url()` 按**样式表目录**解析，直接塞 `./assets/...` 会 404，
  必须 `new URL(url, location.href).href` 转绝对地址。

### 2. 追加动作（新 GLB，不重烘主模型）
- `assets/xmastree-actions.glb`（939 KB，只有骨架 + 4 段动画，无网格）。
- 运行时 `loadExtraActions()` 用 GLTFLoader 加载后把 clip 注册进同一个 mixer。
- `ACTION_NAMES` 增加：`cancan/sillydance/greeting/pose` → `CanCan/SillyDance/Greeting/StandPose`。
- 重定向脚本：`tools/retarget_actions.py`（**逐骨骼世界空间 + 静止姿态补偿**：
  `W_target = W_source × R_source_rest⁻¹ × R_target_rest`，必须按父→子顺序赋值）。
  ⚠️ 绝对不要直接复制 local 四元数——两套骨架静止朝向差 2.19 rad，会整体歪掉。

### 3. 音效
- `sound.js` 新增 `ornament(id)`：13 件挂饰各自独立动机（铃铛泛音 / 木琴 / 布扑 / 滑稽下滑…）。
- 新增程序化 BGM：`startBgm()` / `stopBgm()`，五声音阶琶音 + 低频铺底 + 铃铛点缀，
  右上角音符按钮开关，状态存 `state.bgm`。

### 4. 贺卡
- `window.tree3dMain.snapshot(w, h)`：临时改渲染尺寸渲染一帧并返回 PNG dataURL。
- `makePostcard()` 合成 1080×1350：主题渐变底 + 雪点 + 裁切后的 3D 画面 + 树名 + 日期。
- 右上角相机按钮 / 键盘 `S`；支持保存与 `navigator.share`。

### 5. 镜头与货架
- `controls.enablePan = true`，右键拖平移、双指 DOLY_PAN、`panSpeed = 1.5`、
  `maxTargetRadius = 1.1`；双击画面 `frameModel()` 复位。
- 左键仍走自定义转台（`pointerdown` 里对 `button !== 0` 直接 return，交给 OrbitControls）。
- 货架左右箭头 `#dockPrev/#dockNext`：滚动当前面板的 track，按可滚状态自动显隐。

### 6. 上下摆动
- `applyRootSway` 增加垂直分量：`position.y = base + (sin(phase*2)*0.0055 + 0.004) * amp`。

---

## v110 变更（朋友头像挂饰系列）

### 1. 新增 5 件挂饰（Tripo 扫描人头）
`wangba / abei / dj / maoge / peargod` → `assets/ornaments/ORN_<id>.glb`

原始文件是 Tripo 直出的高模（约 1.9 万面、1024² 贴图 ×2、~700 KB），
全部走 `tools/shrink_ornament.py` 处理：

| id | 面数 | 贴图 | 体积 | 尺寸 |
|---|---|---|---|---|
| wangba | 6000 | 1024 | 360 KB | 0.09 |
| abei | 6000 | 1024 | 393 KB | 0.09 |
| dj | 6000 | 1024 | 416 KB | 0.10 |
| maoge | 6000 | 1024 | 345 KB | 0.09 |
| peargod | 6000 | 1024 | 425 KB | 0.09 |

`tools/ornament-budget.json` 为这 5 件单独放宽：`maxTris 6000 / maxVerts 8000 /
maxImageSize 1024 / maxBytes 600KB`（其余挂饰仍按 400–1200 面 / 512 贴图）。

**实测结论（重要）**：面数 3000 / 6000 / 10000 在同一挂点、同一镜头下**肉眼无差别**；
清晰度瓶颈是贴图——而**源文件贴图本身就是 1024，`--max-tex 2048` 输出仍是 1024**
（工具不会上采样）。要更清晰必须从 Tripo 重新导出 2K 贴图。

### 2. 人像挂饰的朝向与外推
- `FACE_OUT` 集合（tree3d-main.js）：这 5 件的正面（模型 +Z）对齐到**径向朝外**，
  不再随机自转，否则挂上去只能看到后脑勺。
  `o.root.quaternion.setFromRotationMatrix(TMP_M4)`，基向量 = (+X, +Y 沿吊绳向上, +Z 朝外)。
- 落点时额外沿径向**外推 0.028**，让人脸不被树叶吞掉。
- 注意：`TMP_UP` 是 `updateRopeMesh` 的常量参考轴，**不能复用**，人像朝向用的是 `TMP_UP2`。

### 3. 性能
18 件同时挂（含 5 个 6000 面头）最坏 10.8 万面，帧耗时仍 **4.13 ms**（挂之前也是 4.13 ms）。

---

## v120 变更（拖拽手感 + 甩掉挂饰）

### 1. 弃用「点击取下」，改成「甩掉」
- 轻点挂饰不再删除，只会放回原位。
- 按住挂饰拖到树外松手 → `throwOrnament()`：脱绳自由飞行（重力 9.0 + 自转 16 rad/s），
  1.6s 或落地后从场景移除，同时从存档里删掉（`orn:changed { removed: true, thrown: true }`）。
- 松手瞬间会按最终坐标**重新判定一次**是否还在树上，避免拖动节流丢掉最后一帧的落点。
- `pointerState.moved` 现在也置位 `dragOrn.moved`，否则"一直没命中树"的拖拽会被当成轻点。

### 2. 手机端拖拽不卡了（实测 p90 29.1ms → 16.8ms，4× CPU 降速下）
- 预览射线从 26ms 节流到 **90ms**，且位移 < 2px 时不重复射线（这是最大开销：单次要对 1.5 万面做检测）。
- 拖动期间 `setSubsteps(2)`，松手恢复 4 —— 把物理预算让给拖拽。
- `SUBSTEPS` 从 `updateOrnaments` 内部提升到模块级（原来是函数内 `const`，`setSubsteps` 赋值会 ReferenceError）。

### 3. 落点白点与拖影分离
- 拖影（ghost）抬升：鼠标 16px / 手指 **104px**。
- 落点白点单独抬升：鼠标 0 / 手指 **52px**（射线也在这个高度打，所以点就落在白点处）。
- 结果：手指不再同时盖住两者，白点在手指上方、拖影再高一档。

### 4. 手机端渲染分辨率（v130，最有效的一刀）
- `MAX_DPR = COARSE ? 1.6 : 2`：手机 DPR 常见 3，按 3 渲染等于 3.5 倍填充率白烧。
- 自适应降级：`adaptQuality()` 每 1.2s 采样平均帧时间，>26ms 就把 pixelRatio 降 0.2（最低 1.0），
  长时间 <15ms 再升回 `MAX_DPR`。降级只走 `applyDpr()`，**不触发 `frameModel()`**，否则会打断用户的平移/缩放。
- 桌面端保留 2× 上限；拖动时拖影抬升 56px，落点白点不再被挡。

### 5. 拖拽路径的 CPU 优化（profiler 结论）
- CDP Profiler 采样显示：headless（软件光栅）下 60% 时间在 `(program)`，JS 里最大的是
  `bandSample`/`queryCollider`（SDF）与 `applyBoneTransform`（锚点 CPU 蒙皮求值）。
- 已做：拖动期间**冻结其余挂饰的物理**（锚点同步循环与主物理循环都跳过）、
  锚点世界坐标**隔帧更新**（`o._anchorDue` 交替）、射线节流（触屏 90ms / 鼠标 40ms + 位移 <2px 跳过）、
  拖动时 `SUBSTEPS = 1`。
- 注意：`fpsAcc` 等自适应状态必须声明在 `animate()` 首次调用之前（模块顶层），否则 TDZ 报错。

### 6. 撤回「拖动时冻结物理」+ 更强的手机渲染瘦身（v131）
修复两个由优化引入的回归：
- **浮空 / 松手全跳**：上一版在拖动时 `continue` 跳过其余挂饰的物理与锚点更新，导致它们停在半空，
  松手瞬间被绳长约束拽回 → 全树一起跳。**已完全撤回**（锚点也恢复每帧更新）。
  实测：拖动中其余挂饰位移 0.008~0.021（正常摆动），松手时非被拖挂饰的位移 0.0016~0.0042（正常），
  只有被拖的那件 0.063（这是 rehang 本身）。
- **仍然卡**：profiler 显示 headless 里 60% 时间在 `(program)` 光栅化，所以继续砍像素：
  - 触屏 `antialias: false`（MSAA 在手机上非常贵）
  - `MAX_DPR` 触屏 1.6 → **1.35**
  - 自适应降级保留：>26ms 每 1.2s 降 0.2，最低 1.0；只走 `applyDpr()` 不动相机。

### 7. 真正的手机卡顿原因：实时 backdrop-filter（v132）
用户实测设备是 iPhone 旗舰机型，GPU 完全不缺，但拖动仍然卡 —— 说明瓶颈不在几何/填充率，
而在 **iOS Safari 的合成器**：

- `.dock` 整条宽度使用 `backdrop-filter: blur(24px)`，覆盖在**每帧都在变的 WebGL canvas** 上；
- `.brand` / `.icon-btn` / `.main-tree-hint` 各有 `blur(14px)` / `blur(8px)`；
- `.drag-ghost` 使用 `blur(10px)` **而且跟着手指每帧移动**。

iOS 对每个 backdrop-filter 区域都要"截取背景 → 模糊 → 合成"，canvas 每帧变化就会让这些区域
每帧重做一遍，属于典型的「GPU 很强也照样掉帧」。

处理：
- `.drag-ghost` **全局**去掉 backdrop-filter（它每帧移动，任何模糊都是纯负担）。
- `@media (pointer: coarse)` 下 `.dock / .brand / .icon-btn / .main-tree-hint / .dock-arrow / .face-cta`
  全部 `backdrop-filter: none !important`，改成为更实的半透明底色（视觉差别很小）。
- 同时保留 v131 的触屏渲染瘦身：`antialias: false`、`MAX_DPR 1.35`、自适应降级。

⚠️ 给后续接手的人：**不要把 backdrop-filter 加回覆盖 canvas 的大面积元素**，尤其是会移动的。
真要做玻璃感，用一层静态的预模糊图片，或者只在 canvas 停止更新时启用。

### 8. 撤回过度降质 + 用「渲染/物理解耦」换来真正的余量（v133）
上一版为了省性能把触屏降到 `antialias:false` + `MAX_DPR 1.35`，用户反馈**更糊了、卡也没好** —— 已全部撤回：
`antialias: true`、`MAX_DPR: 2`（手机也按 2× 渲染）。自适应降级也改保守：只有连续 3 个窗口平均帧 >33ms
（<30fps）才降，且**底线 1.5×**，不会再糊成 1.0×。

真正的性能改动（不牺牲画质）：
- **物理与渲染解耦**：`updateOrnaments` 用累加器限到 **50Hz**（120Hz 屏上原来等于多算一倍多）。
  实测空闲帧 p90 12.5ms → **8.5ms**。
- **触屏限 60fps**：`renderAcc` 累加器跳过多余帧，ProMotion 120Hz 不再双倍渲染；物理 dt 照常累积，
  不会因为跳帧变慢。
- 新增 `?perf=1` 诊断浮层：右上角实时显示 fps / ms per frame / dpr / orn / canvas 尺寸。
  用墙钟统计（早期版本用 dt 累加，会算出 238fps 这种假数字）。

⚠️ 已知坑：`perfEl` / `fpsAcc` 这类状态必须声明在模块顶层（`animate()` 首次调用之前），
否则 TDZ 报 `Cannot access ... before initialization`。这个坑已经踩过两次。

---

## v140（按外部优化方案验收后的落地）

### ✅ 采纳 1：预览改用 SDF Sphere Tracing（收益最大，已实测）
`previewAt()` 原本每次都 `pickRay.intersectObjects(treeMeshes)`，对 1.5 万面 SkinnedMesh 求交：

| | p50 | p90 | max |
|---|---|---|---|
| 改前（网格射线） | **25.0 ms** | 29.6 ms | 32.6 ms |
| 改后（SDF 步进） | **0.0 ms** | **0.4 ms** | 2.3 ms |

实现：`sdfSurfacePoint()` —— 先 `ray.intersectBox(treeBox)` 拿入射点，再用现成的
`queryCollider()`（3 段带状 SDF + 手臂胶囊）做球体步进，步长 `s*0.9`（带状体积不是严格 SDF，
保守一点避免穿透薄层），命中 `s < 0.006` 返回表面点。SDF 未命中时**回退到精确网格射线**，保证不会点不中。

- 拖动中：`dragOrn` 的位置也改走 SDF，且**去掉 90ms 节流**（SDF 太便宜了），只保留 1px 抖动过滤。
- 松手那一帧：仍做一次精确 `pickTreeHit()`，拿三角形重心做蒙皮绑定（锚点精度不受影响）。

拖拽帧耗时（4× CPU 降速、390×844）：**p50 16.7 → 4.2 ms，p90 25.0 → 8.3 ms**，和空闲基本一致。

### ✅ 采纳 3（改了做法）：缩略图改为按视口惰性烘焙
原方案是"离线出图 + 删除运行时烘焙"。因为静态 webp 是 Blender 渲染，和 App 内光照不一致，
改为**保留 App 内渲染但惰性化**：`IntersectionObserver` 只渲染货架视口内（含 240px 余量）的卡片，
其余滚到附近再补；拖动进行中自动让路。开页烘焙数 **18 → 8**。

### ✅ 采纳 4：去掉 animate() 里的 DOM 查询
`updateBgShift()` 缓存 `stage` 元素，且变化 <0.5px 不写样式。

### ❌ 不采纳 2：树模型减面 15,446 → 6,800
理由（按实测）：
1. **瓶颈不在这里**。profiler 里 60% 是 `(program)` 光栅化（当时 3× DPR），顶点/蒙皮不是瓶颈；
   15.4k 面在任何现代 GPU 上都是零头。
2. **会破坏碰撞**。`assets/xmastree-sdf-bones.bin` 是从**这份几何**烘焙的带状 SDF
   （`tools/bake_sdf_bones.py`）。减面后视觉表面和碰撞表面会错位，挂饰会穿模或浮空，
   要一起重烘焙并重新调 `MIN_CLEARANCE`。
3. **`tripo_part_7` 是脸所在区域**，减到 20% 会牵动人脸贴图映射，用户对脸部清晰度很敏感。
4. 旧存档里存的是三角形索引 `tri`，减面后必须做版本迁移（方案里也提到了）。

如果之后确实需要减面（例如要跑低端安卓），建议只把 `Mesh_0.001` 减到 ~4,000 面**并同步重烘 SDF**，
`tripo_part_7` 保持不动。

---

## v141：解除帧率上限（用户反馈"整体变卡"）

### 1. 移除触屏 62fps 限帧
v130 为了省 GPU 加了 `renderAcc` 限帧，结果在 90Hz 屏上会算成 **45fps**（累加器把余数丢掉，
每 2 帧才渲染一次），反而更卡。现已**完全移除**：rAF 本身跟屏幕刷新同步，60/90/120Hz 都能跑满。

### 2. 挂饰物理恢复每帧
v130 把物理降到了 50Hz，在 120Hz 屏上会看出顿挫（位置每 2~3 帧才更新一次）。
SDF 预览把最大开销砍掉之后预算充足，实测**恢复每帧后帧耗时没有变化**（p50 4.2ms 不变），已恢复。

### 3. 回归脚本的假阳性
`preview/verify-fixes.mjs` 重载后只等 `count > 0` 就读取，而挂饰是异步加载 GLB，
第二件还没到时读到 1，被误判成"持久化丢失"。已改成等 `count >= 2`。

### 当前实测（390×844 / 4× CPU 降速，12 件挂饰）
| | p50 | p90 | max |
|---|---|---|---|
| 空闲 | 4.2 ms | 4.3 ms | 4.5 ms |
| 拖动 | 4.2 ms | 8.3 ms | 33 ms |

---

## v150：落点就是白点 + 去掉拖影黑底

### 1. 落点改用白点坐标（用户反馈"礼物图标处才是落点"）
原来 `finish()` 用的是 `drag.lastX/lastY`，那是**拖影（幽灵图标）**的位置（手指上方 96px）；
白点在 `previewX/previewY`（手指上方 52px）。所以视觉上白点在下、实际挂到上面去，差 44px。
现在松手用 `previewX/previewY` 放置 —— 实测锚点与白点误差 **2.2px**（此前 52px）。

### 2. 拖影去掉深色底板
`.drag-ghost` 原本是「74px 深色圆形底板 + 金色描边 + 大投影」，在没有 backdrop 模糊之后
就变成一圈实心黑边压在挂饰上。现在 `background/border/box-shadow` 全部去掉，只保留图标本身
和一层很淡的 drop-shadow；`is-over-tree` 状态改为轻微放大 + 金色柔光。

### 3. 顺带修了一个会"丢挂饰"的真 bug
`restoreOrnaments()` 里某件 GLB 偶发加载失败时，`api.add()` 返回 null，该件被**静默丢弃并立刻
`saveState()` 覆盖存档** —— 等于永久丢失。现在：
- `loadOrnProto()` 失败自动重试一次（延迟 320ms），且不缓存 rejected promise；
- `restoreOrnaments()` 对每件做一次 500ms 后的重试，仍失败则**保留记录在存档里**并 `console.warn`。

---

## v160：黑框真凶 + 拖拽手感统一

### 1. "黑色方块"是我自己加的
上一轮在 `css/style.css` 末尾追加的移动端性能块里，我给 `.drag-ghost` 又写了一次
`background: radial-gradient(...)`。而 `.drag-ghost` 的 `border-radius` 是 `0`，
于是深色径向渐变变成一个 **62×62 的方块**压在图标后面。
之所以"只有拖到某个范围"才明显：这块底色本来就一直在，只是压在深色树体上看不出来，
拖到树下方的浅色背景才暴露。
→ 现在 `background: none !important; border: 0 !important; box-shadow: none !important;`
**绝对不要再给 .drag-ghost 任何背景**。

### 2. 两套拖拽 UI 统一为"白点落点"
原来只有"从货架拖到树"有白点；在树上重新挪挂饰时，挂饰直接贴在手指处的树面上，没有白点，
松手位置也按手指算。现在两条路径共用同一套参数：

- `tree3dMain.setDragLift({ mouse: {preview:0, ghost:44}, touch: {preview:52, ghost:96} })`
  由 app-main 注入，唯一真源。
- 拖动中：白点 = 指针上方 `preview` px 处的树面点（SDF 求得）；挂饰本体沿相机上方
  抬 `ghost - preview` px（`screenUpWorld()` 按当前视距把像素换算成世界单位）。
- 松手：用 `pickTreeHitAt(clientX, clientY - preview)` 精确取点，锚点落在白点处。

实测（触屏 390×844）：手指 415px → 白点 377px → 挂饰本体 333px → 落点锚点 367px（与白点差 3/10px）。

### 3. 关于外部 `tree-me-impeccable-ui.zip`
**不能用整包替换**：那份是基于 v118 左右的代码，`sdfSurfacePoint` 出现 0 次 ——
没有 v140 的 SDF 预览优化，替换会把预览射线改回 25ms/次（拖动必卡）。
他们的 HTML 是旧版本文案重写（info 里还写着"轻点取下"，而现在是"拖到树外甩掉"）。
CSS 独有选择器只有 18 个（`.dock-inner` / `.action-group` / hover 态等），属于小 polish，
要合只能单独挑，不能换文件。

---

## v170：采用 Gemini 的 UI 重构（仅换 index.html + style.css）

### 先更正我上一轮的判断
我说"他只改了 ±几像素"是**错的**。我的对比脚本只统计了「两边都有、且值不同」的声明，
**他们删掉的 108 处声明、以及整套旧配色令牌完全没被统计**。补上删除项后事实是：
删了 7 处 `backdrop-filter`、8 处 `border-radius`、7 处 `box-shadow`，并删掉 `--cream/--gold/--serif` 一整套奶油金令牌。

### 实测校验他的宣称（全部成立）
| 宣称 | 实测 |
|---|---|
| `border-radius: 999px` = 0 | 0 ✅ |
| `backdrop-filter` = 0 | 0 ✅ |
| 英文眉标（MAKE IT YOURS 等）= 0 | 0 ✅ |
| 单一朱红 `#d93829` | `--accent: #d93829`，仅此一个强调色 ✅ |
| MD5 | index `32e2f4cd…` / css `a36f0dd5…`，与我分析的包一致 ✅ |

### 兼容性验证（关键）
- 我 JS 用到的 **56 个 DOM ID**：他 HTML 里**一个不缺**（`ids_js - his_ids` 为空）
- JS 动态生成的 class（`ornament-card` / `action-card` / `theme-card` / `drag-ghost` 等）在他 CSS 里**都有定义**
- `--bg-shift`（背景视差）、`.toast`、`.main-tree-hint`、`.is-over-tree` 均保留

### 已落地
只替换 `index.html` 与 `css/style.css`，**JS 一行未动**（`tree3d-main v129` / `app-main v41`，SDF 加速、甩掉、白点落点、恢复重试全部保留）。
并修正了他文案里的过期描述：「轻点取下」→「拖到树外松手就是甩掉」。

### 回归（两轮全过）
```
tap=3  甩掉=2/2  drag=true  reload=2  problems=0
```
面板：挂饰 18 / 动作 10 / 背景 3 tab 切换正常；贺卡生成 737KB；换脸弹窗正常；
桌面左右箭头点击 scrollLeft 0 → 572（移动端按其设计隐藏，改为滑动）。
拖影无黑底、白点仍为落点。

---

## v171：白点与拖影拉开距离

原来触屏是「白点 +52px / 拖影 +96px」，只差 44px，而图标本身高 62px ——
**图标底边几乎压在白点上**，用户看不清落点。
现在改为「白点 +40px / 拖影 +132px」，实测：
- 手指 289px → 白点 248px → 拖影中心 157px
- 拖影中心到白点 **91px**，图标下沿到白点 **61px** 的净空

`DRAG_LIFT` 仍是唯一真源，同步给 tree3d（树上的挂饰重拖也用同一套），
并在 `pointerdown` 时二次同步，避免 tree3d 未加载完导致配置没生效。

---

## v180：按 impeccable / taste-skill / emil-kowalski 重新设计 UI（功能零改动）

只重写 `css/style.css`（+ 版本号），`index.html` 结构、56 个 DOM ID、所有 class、JS 一行未改。

### 从三个 skill 里提取的硬规则（实际落地）
| 来源 | 规则 | 落地 |
|---|---|---|
| impeccable | 砍掉「卡片套卡片 / 浮在 3D 上的毛玻璃」；一个决策点 ≤4 项；单一强调色 | 通栏托盘 + 无玻璃；朱红 `#e2422f` 只用于主操作与激活态 |
| impeccable | 禁 cream+gold 渐变与装饰性英文眉标 | 去掉金米渐变；`MAKE IT YOURS / YOUR POSTCARD` 类眉标 0 处 |
| taste-skill | 禁滚动淡入、禁文字视差、克制文案 | 无滚动动画；动效只有按压/入场 |
| emil-kowalski | 按压必须有反馈、禁用 `transition: all`、自定 ease-out、只动 transform/opacity | 全站 `:active{scale(.97)}`；`transition: all` = 0；`--ease-out: cubic-bezier(.22,.9,.28,1)` |
| emil / mobile-native | 触控目标、去 tap 高亮、safe-area、禁输入缩放 | 控件 38–44px；`-webkit-tap-highlight-color: transparent`；`env(safe-area-inset-*)`；输入 16px |
| emil / animation-perf | 移动元素禁用 backdrop-filter | `backdrop-filter` 全站 **0** 处 |

### 设计决定
- **字体**：系统栈（PingFang / Noto Sans SC），不加载 webfont；标题 650 权重、`-0.01em` 字距；计数用 `tabular-nums`。
- **色板**：松墨底 `#06110d`/`#0a1a14` + 墨色文字层级（100/74/46%）+ 单一朱红；画册主题切换为暖纸 `#f6f4ee` + 纸墨 `#17201a`（chrome 整体反色）。
- **底栏**：全宽托盘、1px 顶线、三段式（tab / 工具 / 计数），tab 激活态是 2px 朱红下划线，挂饰**开放陈列无边框**，hover/active 才出现 6% 白底。
- **按钮**：主操作实心朱红；次操作 1px 描边；图标按钮收进一条分段控制条（1px 分隔线）。
- **弹窗**：画廊暖白、18–24 圆角、单层投影、无模糊；裁切框收窄到 268px 保证按钮在视口内。
- **反馈**：toast 移到顶栏下方（原来压在 dock 上方会和操作提示打架）。

### 验证
```
反模式审计: 999px 胶囊 0 / backdrop-filter 0 / transition:all 0 / 英文眉标 0
弹窗适配:   桌面 1280×860 与手机 390×844 下"应用到树上"按钮均在视口内，scrollH == clientH
交互回归:   tap=3 甩掉=2/2 drag=true reload=2 problems=0（跑两轮）
面板:       挂饰 18 / 动作 10 / 背景 3，画册主题 chrome 反色正常
```


---

## v190：动作精简 / 首访引导 / 圣诞帽 / 动效层

### 1. 删除「甩头」「站姿」
`ACTIONS` 与 `tree3d-main` 的 `ACTION_NAMES` 同步删除 `headbang` / `pose`，动作面板 10 → **8**。
存档里如果还留着旧值，`loadState()` 会回落到默认动作。

### 2. 默认动作改为「打招呼」
`DEFAULTS.action = 'greeting'`，校验兜底也改成 `greeting`。

### 3. 首次进入的玩法引导卡片（替代原「玩法说明」）
- `#infoModal` 整块重写为 `.intro-card`：徽标 + 标题 + 3 条「图标 / 标题 / 说明」的步骤行 + 底部操作提示 + 主按钮。
- 首次访问（`localStorage.tree-me-intro-seen-v1` 不存在）在树加载完成后 1.1s 自动弹出；
  关闭（按钮 / 叉 / 遮罩 / Esc）即记标记，之后不再自动弹；右上角「说明」仍可随时打开。
- 原来的 `.how-list` 文字堆叠已废弃。

### 4. 命名图标换成圣诞帽
`brand-edit` 由铅笔改为两色圣诞帽（红帽身 + 米白帽檐/绒球），16px，用强调色。

### 5. 动效层（emil-kowalski / animation-performance 的规则）
| 位置 | 动效 |
|---|---|
| 底栏 | 入场 `dock-in` 10px 上浮（spring） |
| 分类切换 | 下划线 `tab-underline` 从中间展开 |
| 卡片 | `card-in` 逐张错峰入场（0–100ms，6 档封顶） |
| 卡片 hover | 上浮 1px + 6% 白底 |
| 弹窗 | 遮罩淡入 + 卡片 14px/0.97 缩放用 `--ease-spring` |
| 引导步骤 | 三条依次 40/100/160ms 浮现 |
| Toast | 下拉 + 缩放 spring 入场 |
| 按压 | 全站 `scale(.96~.98)`，120ms |
| 提示语 | 8 秒后自动淡出，不再常驻 |

`--ease-spring: cubic-bezier(.34,1.32,.64,1)`，只动 `transform/opacity`；
`prefers-reduced-motion` 下全部退化为瞬时。

### 6. 顺带修掉一个会丢挂饰的隐患
`restoreOrnaments()` 恢复失败时**不再写存档**（原来失败即覆盖，等于永久删除），
并对单件 `api.add` 做 try/catch + 500ms 重试。


---

## v200：按 taste-skill 的硬规则重做排版与交互尺度

### 从仓库里提取到的硬规则（system.md / motion.md / SKILL.md 的 Checklist）
1. 正文 ≥16px、任何可读文字 **不低于 13px**；标签 13px / 500；**禁字距大写与小型大写**；句首大写。
2. 按钮 **44px 高**、标签 16px、左右 24px 内距；**一行最多两个动作**；手机上占满宽度。
3. **一套半径**（原来是 6/9/12/18/24 五档，现在 8/12/20 三档）。
4. hover：卡片 **抬 2px** + 边框/底色一档 + 可选柔影（blur 24px、≤10% 墨）；按压 1px。
5. focus ring：2px 动作色、外扩 2px、**无过渡**。
6. 动效 token：`--m-in 150 / --m-out 120 / --m-press 90 / --m-panel 200 / --m-close 120 / --m-slide 240`。
7. 触控目标 44px；两个目标间距 <8px 视为不合格。
8. 卡片间距 24px（手机 12）；标题到正文 48px（手机 32）。

### 落地
| 规则 | 改动 |
|---|---|
| 禁字距大写 | 删掉 `TREE ME` 小标（brand-kicker）、主题卡的 `MIDNIGHT/HEARTH/STUDIO`、邮件眉标；品牌名改为 15px 常规字距、不再 `text-transform: uppercase` |
| 字号下限 | 挂饰/动作/标签 11.5→**13px**；分类 13.5px；工具 12.5px；弹窗正文 12.5→**14px**；引导正文 13.5px |
| 按钮尺寸 | `换脸` 40→**44px**、图标键 40→**44px**（手机 40 视觉 + `::after` 撑到 44 命中区）；`随机/撤销/清空` 30→36px + 44px 热区 |
| 圆角收敛 | 6/9/12/18/24 → **8/12/20** 三档 |
| 卡片 hover | 抬 1px→**2px**，加 24px 柔影；按压改 `translateY(1px) scale(.98)` |
| 动效 token | 增加 `--m-*` 六档命名，hover 入/出分开 |
| 一行两个动作 | 贺卡弹窗原来 3 个按钮 → **保存/分享** 两个 + “重新拍一张”文字链接 |
| 节奏 | 底栏上内距 8→12、tab 行与卡片 4→8；弹窗标题下 6→16px |
| 对比度 | `--ink-3` 46%→**58%**、纸面 42%→56%（过 4.5:1） |
| 贺卡画布 | 删掉 `A VERY SPECIAL` 眉标，标题 96→82px 无字距，`MERRY CHRISTMAS`→`Merry Christmas` |

### 两个真 bug（由回归异常追出来的）
1. `restoreOrnaments()` 可能被调用两次（`tree3d:ready` 监听 + init 直调），同 uid 重建会让 3D 层先移除旧实例并派发 `removed`，上层当成“用户取下”把存档写少。已加 `restoreStarted` 单次守卫 + `restoring` 期间忽略 removed 事件。
2. **手抖的轻点会把挂饰甩飞**：只要 `dragOrn.moved` 为真、且松手点 SDF 没命中，就走“甩掉”。现在要求位移 **≥34px** 才算甩，否则放回原处。

### 验证
```
回归 ×3：tap=3  甩掉=2  reload=2  problems=0
弹窗：手机 390×844 与桌面 1280×860 按钮均在视口内
反模式：999px 胶囊 0 / backdrop-filter 0 / transition:all 0 / 字距大写 0
```


---

## v210：修掉开场 T-pose

### 根因
默认动作 `greeting`（打招呼）的动画片段在**第二个 GLB**（`xmastree-actions.glb`）里，
而这个文件是在主模型加载完成后才异步拉取的。顺序是：

1. `xmastree.glb` 加载完成 → 立刻 `playAction(window.__treeAction || activeAction)`
2. 此时 `clips.Greeting` 还不存在
3. `playAction()` 里 `if (!next) return;` —— **静默返回**，没有任何动画在播
4. Three.js 没有 animation 在跑时，骨架停在**绑定姿势**，也就是 T-pose
5. 之后 `loadExtraActions()` 把 4 个片段加进来，但**没有任何代码回头补播**挂起的动作

所以「一打开是 T-pose，点一下动作面板就正常」——因为点击时才真正找到了片段。

### 修复
- `playAction()` 找不到片段时记到 `pendingAction`，不再静默丢弃；
- `loadExtraActions()` 完成后如果 `pendingAction` 存在就补播，仍为空则回落 `idle`；
- 顺带修 `applyRootSway()`：原来用 `SWAY_BY_CLIP[current]` 取值，而 `current` 是
  `AnimationAction` 对象不是名字，导致**所有动作包括 idle 都按 0.6 摇摆**；改成用 `activeAction`。

### 回归脚本的两个误报（真机不受影响）
1. 「转树」测试从画面中心起手，那里正好有挂饰 → 变成把挂饰拖到树外，触发"甩掉"。
   现在先找一块空白处再起手。
2. 「换位」测试的落点在树外 → 又甩掉一件。改成往树内拖。
3. 「刷新前后数量对比」改为以**刷新前一刻的存档**为准，不再拿更早的读数比。

### 验证
```
开页场景：running: ["Greeting"], current: "Greeting"（此前是 null / 无动作）
回归 ×3：tap=3  甩掉=2  reload=2  problems=0
```


---

## v220：整套 UI 迁移到 Material 3

`css/style.css` 全量重写（1436 行），HTML 结构与 113 个 class、56 个 DOM ID 均未改，JS 未改。

### 1. 颜色：M3 role 体系
不再是散落的硬编码色值，而是一套 **M3 color roles**，深色/浅色两套 scheme：

| role | 深色 | 浅色（画册） |
|---|---|---|
| primary / on-primary | #ffb4a8 / #690005 | #b3261e / #ffffff |
| primary-container / on | #93000a / #ffdad4 | #ffdad4 / #410001 |
| secondary-container / on | #3a4b40 / #d4e8da | #cfe9d9 / #092016 |
| surface / on-surface | #0e1411 / #dfe4e0 | #fdf9f6 / #1b1c19 |
| surface-container-low → highest | #141b17 … #232a26 | #f7f3ef … #e5e1dd |
| outline / outline-variant | #79867f / #3f4a44 | #737a74 / #c3c9c3 |
| inverse-surface / on | #dfe4e0 / #2b322e | #30312e / #f2f0ed |

画册主题通过 `.stage.theme-paper` 覆盖整套 role 实现整体反色，不需要第二份组件样式。

### 2. 形状：M3 corner scale
`4 / 8 / 12 / 16 / 28 / full` 六档，全部走 `--md-shape-*`。

### 3. 字体：M3 type scale
display-small 36 · headline-small 24 · title-large 22 · title-medium 16/500 · body-large 16 ·
body-medium 14 · label-large 14/500 · label-medium 12/500；对话框标题 24/400、按钮 14/500。

### 4. 组件映射
| 界面元素 | M3 组件 |
|---|---|
| 顶栏 | top app bar（title-large + icon buttons，48dp 触控） |
| 换脸 | **extended FAB**（56dp，16dp 圆角，primary-container，elevation 3）；窄屏收成标准 FAB |
| 右上四键 | **segmented control**（48dp，outline-variant 分割线，pill） |
| 底栏 | **bottom sheet**（28dp 顶角 + 4dp drag handle + surface-container-low） |
| 挂饰/动作/背景 | **primary tabs**（48dp，激活态 3dp primary indicator） |
| 随机/撤销/清空 | **text buttons**（14/500，primary） |
| 计数 | **badge**（surface-container-highest 胶囊，满时 error 底） |
| 挂饰列表 | **carousel items**（12dp 圆角，hover 用 surface-container-highest） |
| 弹窗 | **basic dialog**（28dp 圆角，surface-container-high，标题 24/400，按钮右对齐） |
| 提示 | **snackbar**（inverse-surface，4dp 圆角） |
| 输入框 | **filled text field**（56dp，底边 1dp→focus 2dp primary） |
| 滑杆 | M3 slider（4dp 轨、20dp 手柄） |
| 复选框 | M3 checkbox（18dp、2dp 圆角、选中填 primary） |

### 5. 状态层与动效
统一 `button::after` 状态层：hover 8% / focus 12% / press 12%，150ms。
动效曲线用 M3 `standard (0.2,0,0,1)` 与 `emphasized`；时长 150/250/400ms。
底栏 sheet-up、对话框 scale 0.92→1、tab indicator、FAB 按下时圆角 16→12。

### 已验证
```
顶栏不溢出：1280 → groupRight 1272；390 → 384
对话框：face 753/753、card 640、按钮与"重新拍一张"均在视口内
回归 ×2：tap=3  甩掉=2  reload=2  problems=0
```


---

## v230：撤回 M3，恢复上一版

用户反馈 M3 版"太垃圾"，已整体回退。

**为什么 M3 版观感差**（记录，避免以后再走一遍）：
1. M3 深色主题规定 `primary` 必须是**浅色**（#ffb4a8 淡粉），才能和深色 surface 拉开对比 ——
   结果主按钮变成粉红，"节日红"的识别度全没了。
2. M3 要求按钮一律 **full 圆角（pill）**，与我上一版按 taste-skill 收敛的 8/12/20 方角体系冲突，
   整屏变成一堆胶囊，边界感消失。
3. M3 的 bottom sheet 带 28dp 顶角和 drag handle，视觉上把底栏"抬"起来，
   丢掉了"通栏展台"那种贴着画面底边的稳定感。
4. surface-container 一整套色阶让底栏出现 5 层灰绿，反而比单一深色更脏。

**恢复内容**：`css/style.css` 回到 v210 规格 ——
- 色板：松墨 + 单一朱红 `#e2422f`（不是粉）
- 半径：8 / 12 / 20 三档
- 底栏：通栏、1px 顶线、12px 内距、红色 2px 下划线 tab
- 按钮：方角 12，主按钮实心朱红
- 卡片：开放陈列、hover 抬 2px
- 动效：spring 入场 / 卡片错峰 / 按压缩放

> 注：v180~v210 那版没有单独备份（被 M3 覆盖），本次是按 CHANGES 里记录的规格 + 视觉截图重建的，
> 已验证 class 覆盖 100%、回归通过。


---

## v240：暖冬皮肤（在 v230 结构上加一层视觉）

用户反馈"太平面、要暖冬氛围和节日装饰"，在不动 DOM/JS 的前提下追加一层 warm skin：

### 配色从冷松绿 → 暖褐
| 角色 | 之前 | 现在 |
|---|---|---|
| 背景 | #06110d 冷墨绿 | #150e0a 暖褐 |
| 底栏 | #0a1a14 冷绿 | 暖褐渐变 #2b1c15 → #150e0a |
| 分割线 | 冷白 13% | 黄铜 `rgba(233,192,138,.22~.34)` |
| 强调 | #e2422f | #d1482f（更暖） |
| 纸面 | #f6f4ee 冷白 | #fbf3e3 奶油 |

### 节日装饰元素
- **灯串**：底栏顶沿一排发光小灯（`repeating radial-gradient` + drop-shadow 暖光），桌面 28px 间距 / 手机 24px
- **黄铜细线**：tab 行与卡片行之间一条两端淡出的金线；对话框内圈加 1px 黄铜内框
- **暖光溢出**：底栏向上 70px 的橙色光晕；月亮、星星全部改成暖色
- **衬线标题**：品牌名、分类 tab、对话框标题改用 Iowan/Palatino/宋体 衬线，文字不再"工整冷淡"

### 照片背景统一调暖
内置的雪夜/暖屋图本身偏蓝，用 `sepia(.34) saturate(1.16) hue-rotate(-18deg)` + 暖色叠层
（底边火炉橙、四角 bokeh）整体压暖，画册主题同步改成奶油纸 + 黄铜网格。

### 交互状态也带暖光
- 卡片 hover：暖色底 + 黄铜描边 + 上浮 2px
- 主按钮：红色渐变 + 内高光 + 橙色投影
- 激活动作：红色渐变胶囊 + 暖光
- toast：暖褐底 + 黄铜边


---

## v250：二维码分享 + 只读分享页

### 1. 服务端 `server/index.mjs`（零依赖 Node，跑在任何云服务器上）
| 接口 | 作用 |
|---|---|
| `POST /api/trees` | 存一棵树的快照 → `{ id, url }`（url 是**绝对地址**，用请求 Host 拼） |
| `GET /api/trees/:id` | 读快照（顺手把 views +1） |
| `GET /api/stats` | 已存树的数量 |

- 同一个账号 10 分钟内重复分享 → 返回同一 id（不会刷出一堆副本）
- 配额：默认 **4 次/小时、8 次/天（按 IP）**，全局 2 万棵上限；可用 `QUOTA_HOUR` / `QUOTA_DAY` / `MAX_TREES` 覆盖
- 校验：树名 ≤20 字、挂饰 ≤24 件、锚点必须是 `{bone, local}`（可选 tri/bary）、脸部 dataURL ≤220KB、整体 body ≤1.5MB
- 存储：`data/trees/<id>.json`
- 静态托管：同一个进程同时发页面，**前后端同源**，不用配 CORS
- 缓存策略：html/js/css 用 `no-cache`（改了立即生效），图片/模型长缓存

### 2. 只读分享页 `view.html` + `js/view-main.js`
- 首屏拉快照 → 设置全局量 → **动态 import** 同一个 3D 模块（保证表情/动作/光照在初始化前就绪）
- 顶部：`<树名>`；底部：作者署名（可点，来自 config.author 或快照）+ **「我也要种一棵」**（回 `./?from=<id>`）
- 只读：`window.__TREE_READONLY` 让 3D 模块**不拾取挂饰**，只允许转视角/缩放；动作固定为快照里的那一个
- 取景：分享页没有底部 dock，用 `__TREE_VIEW_DOCK = 150` 让 `frameModel()` 按相同留白构图
- 铺满：`.page` 在分享页没有 `.app` 包裹，补了 flex 列，否则 3D 舞台会塌成内容高度

### 3. 贺卡印二维码
- `makePostcard(shareUrl)`：右下角画 180px 二维码（白底圆角块 + 静区），上方一行「扫码看这棵树」，位置在页脚细线之上，不与日期打架
- 打开贺卡时先 `ensureShare()` 上传拿链接，再生成带二维码的图；没配服务器就只出图不印码
- 「分享」按钮：有链接时优先分享**链接**（对方点开就是这棵树），否则回退分享图片

### 4. 验证（本地 8787 全链路跑过）
```
POST /api/trees        -> 201 { id, url: http://127.0.0.1:8787/view.html?id=... }
GET  /api/trees/:id    -> 200 同一棵树
配额                    -> 第 5 次 429（默认 4/h）
只读页                  -> 3 件挂饰还原、动作 SillyDance、作者「小林」、拖动不产生挂饰拖拽（drag=null）
贺卡                    -> 1080×1350，右下角二维码 15632 暗像素 / 16762 亮像素
```


---

## v260：Cloudflare Workers 适配（同一套快照协议）

Node 服务（`server/index.mjs`）跑在 VPS 上；Cloudflare 没有文件系统，因此补了一个 Worker 适配：

### 新增
- `worker/index.js` — 快照 API，存储换成 **D1**（SQL），静态页面走 `env.ASSETS`
- `worker/schema.sql` — `trees(id, data, created_at, ip, sig)` + 三个索引
- `worker/test-local.mjs` — 用 `node:sqlite` + D1 shim 在本地跑**真实 Worker 代码**，校验 SQL 与配额
- `wrangler.toml`（根目录）— `[assets] directory = "./"`，一次部署同时提供页面和接口（同源，无 CORS）
- `.assetsignore` — 不把 `data/ server/ worker/ tools/ preview/` 和文档发到公网

### 删除
`worker/wrangler.toml`、`worker/local-server.mjs`、`worker/test-worker.mjs`（都是旧 2D 协议的遗留物）

### 本地验证（真实 SQLite，不是 mock 逻辑）
```
12 passed, 0 failed
POST /api/trees      -> 201 + 绝对地址
10 分钟重复分享       -> 复用同一个 id
GET /api/trees/:id   -> 同一棵树，views 累加
未知 id              -> 404
空快照 / 树名带链接    -> 400
同 IP 第 5 次/小时     -> 429
/api/stats           -> 5
非接口请求            -> 交给 ASSETS
```


---

## v270：已上线 Cloudflare

**线上地址：https://tree-me.l1530572519.workers.dev**

### 部署方式
- 便携版 Node 26（`D:\ds_workspace\dev\node`，未装系统 Node、无需管理员）
- wrangler 4.170.0 装在同一个目录，XDG 目录指到工作区（否则 `%APPDATA%` 被沙箱拒绝）
- D1：`tree-me` / `a4960162-cb89-4352-9fb8-0fd87f987f9b`（region WNAM）
- 一个 Worker 同时提供静态页面和 `/api/*`，同源，无 CORS

### 线上验证（真实请求）
```
GET  /                      200  15668 bytes
GET  /view.html             200
GET  /assets/xmastree.glb   200  2417688 bytes
POST /api/trees             201  {id, url: https://tree-me.l1530572519.workers.dev/view.html?id=...}
GET  /api/trees/:id         200  name=线上测试树 author=L1530 orn=3 views=1
GET  /api/stats             200  {"trees":0}（已清测试数据）
分享页渲染                  3D 树 + 2 件挂饰 + 作者署名 + 我也要种一棵
编辑器贺卡                  1080×1350，右下角二维码指向 /view.html?id=...
```

### 顺手修的
- `.assetsignore` 补全：`wrangler.toml`、`.wrangler/`、`server/`、`worker/`、`tools/`、`data/`、`preview/`、旧 `js/tree3d*.js`、构建产物 `xmastree-processed.glb` / `goodvertree-starfix.glb` / `_ornament-variants/`
  验证：以上路径线上全部 404，必需资源全部 200
- Worker 增加 CORS（`ALLOWED_ORIGIN`），供将来 Pages + Worker 分离部署
- 删除 `preview/` 下 43 个 Edge 测试配置目录，释放 **13.58 GB**


### 上线后修的一个真问题
窄屏顶栏溢出：实测 360/390 宽时工具栏右缘到 408px（视口 390），最后一个信息按钮被切掉。
改法（`@media (max-width: 430px)`）：「换脸」收成 40px 图标 FAB、图标按钮 38px（命中区靠 ::after 撑到 42）、
品牌字号 17px / 名宽 22vw。改后实测右缘 353(360) / 382(390) / 406(414)，三种宽度都不再溢出。

### 顺带
- `.assetsignore` 补全后，线上 `wrangler.toml` / `server/` / `worker/` / `tools/` / `data/` / `.wrangler/` 全部 404
- 清空 D1 里我测试用的两棵树，`/api/stats` 归零


---

## v280：换成好看的域名（Pages）

用户嫌 `tree-me.l1530572519.workers.dev` 难看。查证：

- `l1530572519` 是**账号子域**，首次建 Worker 时自动生成；接口改不了：
  `PUT /accounts/:id/workers/subdomain` → **10036 Account already has an associated subdomain**
- Worker 名（`tree-me`）能改，但改完仍是 `<名>.l1530572519.workers.dev`，治标不治本
- **Pages 的子域是独立的**，与账号子域无关

### 架构调整
| | 之前 | 现在 |
|---|---|---|
| 站点 | Worker 静态资源 `tree-me.l1530572519.workers.dev` | **Pages `friendmas-tree.pages.dev`** |
| 接口 | 同一个 Worker | 同一个 Worker，**只留 `/api/*`** |
| 域名关系 | 同源 | 两个域名，靠 CORS（Worker 已有 `ALLOWED_ORIGIN`） |
| 前端配置 | `shareApi: ''` | `shareApi: 'https://tree-me.l1530572519.workers.dev'` |

### 细节
- `PUBLIC_ORIGIN = https://friendmas-tree.pages.dev`，快照里的分享地址指向前台域名
- 分享地址用 Pages 规范路径 `/view?id=`（`/view.html` 会被 308 到 `/view`，省一跳）
- 访问接口域名根路径 → **302 跳回 pages.dev**，旧链接不会白屏
- 探测时误建的 `treeme` / `merry-tree` / `xmastree` 三个 Pages 项目已删除

### 线上验证
```
https://friendmas-tree.pages.dev/                 200
https://friendmas-tree.pages.dev/view?id=…        200（渲染 2 件挂饰、作者、CTA）
https://tree-me.l1530572519.workers.dev/   302 → pages.dev
/api/stats（带 Origin）                    200 + CORS 头正确
OPTIONS /api/trees                         204
POST /api/trees（Origin=pages.dev）        201 → https://friendmas-tree.pages.dev/view?id=…
贺卡二维码                                  指向 pages.dev
```


---

## v281：接上作者文章链接

`js/config.js` 的 `author.url` 指向用户的公众号文章
（`https://mp.weixin.qq.com/s/ko7Ay2gG8640djt7_GtVpw`），分享页底部显示可点署名。

- 没有填 `name` 时，分享页退化成「作者的文章」，不会出现「作者 作者」这种重复
- 链接带 `target="_blank" rel="noopener noreferrer"`
- 验证：线上走完整链路（编辑器拍贺卡 → 上传 → 打开分享页）
  ```
  share.url = https://friendmas-tree.pages.dev/view?id=…
  authorLink.href = https://mp.weixin.qq.com/s/ko7Ay2gG8640djt7_GtVpw
  authorLink.text = 作者的文章
  ```


---

## v282：修「点分享没反应」

### 复现
线上点「分享」→ 只弹 `分享取消了。`，没有任何可见结果。原因：旧代码依赖 `navigator.share`：

- 桌面 Chrome/Edge：API 存在，但在非手势/无系统分享面板时 **reject**
- 微信内置浏览器：**没有** `navigator.share`
- 两条路都失败后，只剩一句「分享取消了」，用户视角就是「按了没用」

### 改法：不依赖系统分享，改成面板
点「分享」展开一个面板（卡片弹窗内）：
- **链接**（只读输入框，打开时自动全选，微信里可长按复制）
- **复制链接**：`navigator.clipboard` → 失败时退回 `textarea + execCommand`（微信里 clipboard 常被拦）
- **系统分享**：只有在 `navigator.share` 存在时才显示
- **微信场景提示**：「点右上角『···』→ 发送给朋友；发朋友圈先保存图片」
- 打开时 `scrollIntoView`，避免面板被挤到折叠线以下

### 验证（真实手势，不是脚本 click）
```
shareSheet.hidden = false
shareUrl.value    = https://friendmas-tree.pages.dev/view?id=…
点击「复制链接」→ toast「链接已复制，去粘贴给朋友。」
navigator.clipboard.readText() = https://friendmas-tree.pages.dev/view?id=mvzm57qus   ← 完全一致
```


---

## v290：按用户描述的流程重做贺卡

用户要的流程：**拍照 → 可退出重拍 → 写寄语(≤50) → 点「分享这棵树」→ 生成带寄语+二维码的新图**。

### 贺卡弹窗新结构
```
[贺卡预览]                     ← 只有照片 + 树名，没有二维码
拍得不好？点最下面「重新拍一张」退出重来，不扣次数。
写一句寄语 可选，最多 50 字  [____________]  0/50
[保存图片] [分享这棵树] (i)
            ↑ 点 i 展开：会发生哪三件事
[分享结果] https://friendmas-tree.pages.dev/view?id=…  [复制链接]
重新拍一张
```

### 行为
| 动作 | 结果 |
|---|---|
| 打开贺卡 | 生成**无二维码**的基础卡片 |
| 输入寄语 | 实时计数 x/50，超过截断，存进 `state.blessing` |
| 点 `i` | 展开三行说明（存档/生成新图/只读分享） |
| 点「分享这棵树」 | 上传快照 → 用照片+寄语+二维码**重新生成一张图** → 替换预览 → 显示链接与复制 |
| 分享成功 | 自动收起说明面板，滚到链接行 |

### 数据层
- 快照新增 `blessing`（≤50 字，去链接），Worker 与 Node 服务端同步
- 去重签名包含寄语，改寄语会生成新快照
- 分享页底部新增寄语行（衬线斜体、最多两行）

### 验证（线上真实手势）
```
i 按钮      → shareInfo 展开，aria-expanded=true
寄语输入     → 9/50
分享前预览   → 卡片右下角无白色二维码块
分享后        → 新图含「今年也要开开心心呀」+ 二维码
链接          → https://friendmas-tree.pages.dev/view?id=2w99yggwh
服务端        → GET /api/trees/:id 返回 blessing="今年也要开开心心呀"
分享页        → 底部显示「今年也要开开心心呀」
```


---

## v291：修「点分享又重拍 + 没有二维码」

### 两个原因
1. `makePostcard()` 每次调用都执行 `api.snapshot()` —— 场景一直在动，第二次截的图自然和用户看到的不一样。
2. 上传失败（多半是被 4 次/小时 的配额挡住）时，代码只弹了一句 toast，然后**照样生成了一张没有二维码的图**，等于骗用户分享成功。

### 改法
- 打开贺卡时截一次，存 `cardPhoto`；「分享这棵树」复用它，**不再重新截图**
  - 验证：`cardPhotoLen` 分享前后都是 487458（同一张），且分享前把动作切到 SillyDance，卡片里仍是 ArmFlex 的姿势
- 上传失败不再生成图：显示红色内联提示（`#shareError`），并保留原卡片
  - 验证：把 `QUOTA_HOUR` 临时设 0 → `shareError` = "你刚做过了，等一会儿再试"，卡片长度不变、链接行不出现
- 配额放宽并可配：默认 **12 次/小时、30 次/天**（`QUOTA_HOUR` / `QUOTA_DAY` 环境变量覆盖）
- `worker/test-local.mjs` 固定 `QUOTA_HOUR=4` 保持断言稳定，12/12 通过


---

## v292：修「invalid snapshot」

服务端 `cleanSnapshot()` 有两个会**整单拒绝**的条件，线上都踩中了：

| 触发条件 | 之前 | 现在 |
|---|---|---|
| 树上**没有任何挂饰** | 400 invalid snapshot | ✅ 201，空树也能分享 |
| 树名里有 `@` / `.com` / 链接 | 400 invalid snapshot | ✅ 201，**剥掉**链接后入库，不整单拒绝 |
| 完全空（无名字无挂饰） | 400 | 400，但返回人话：`这棵树的数据不完整，刷新页面再试一次。` |

另外：
- 400 响应统一加 `hint` 字段，前端直接显示（以前只显示英文 `invalid snapshot`）
- `worker/test-local.mjs` 补了三个用例：完全空→400、带链接→201 且已剥离、0 挂饰→201，**13/13 通过**

线上复测：
```
{"name":"空树测试","ornaments":[]}          -> 201
{"name":"home@me.com","ornaments":[]}      -> 201（存下来的名字已剥离）
{"name":"","ornaments":[]}                 -> 400 + hint
```


---

## v300：按 review 修 6 个 Bug + 排版微调 + OG

### 一、Bug（全部核对属实并修复）

| # | 问题 | 修法 | 验证 |
|---|---|---|---|
| 1 | 去重签名漏 `face`，10 分钟内换脸重分享会拿到旧树 | `sig` 加入 `sha1(face)` | 换脸 → 新 id；同内容 → 复用 id |
| 2 | `views` 回写没挂 `ctx.waitUntil`，isolate 回收会丢计数 | `readTree(id, env, ctx)` + `ctx.waitUntil(write)` | 连续访问 views 1→2→3 且落库 |
| 3 | 暖纸主题分享页文字糊底（浅字压浅底） | `view.css` 补 `.theme-paper` 深墨文字 + 浅纸底栏 | `ownerColor rgb(44,29,19)`、底栏浅纸渐变 |
| 4 | `view.html` 引用 `style.css?v=74`（主页已 78）；动态导入没带版本 | 版本对齐 78 / `view.css?v=4` / `VIEW_MAIN?v=4` / `import('./tree3d-main.js?v=136')` | 线上 index 与 view 的 CSS 版本一致 |
| 5 | 隐私文案说"不会上传"，但分享时确实存脸 | 两处文案改为「本地编辑；仅在你点分享时保存裁好的小脸」 | 文案已替换 |
| 6 | `manifest` 描述过时（六个动作/三套背景） | 改为 18 件挂饰 / 10 个动作 / 3 套背景 | 已更新 |

另：`THEME_PHOTO` 从 `/assets/...` 改回相对路径，便于以后挂子路径。

### 二、排版（采纳 4 条，否决 2 条——有实测数据）

采纳：
- 寄语去掉 `italic`（中文无真斜体，强行拉斜发虚），改 `letter-spacing: .02em`
- 分享页作者名 `40vw → 58vw`（≤480 时 80vw）
- `.info-dot` 加 `::after` 44px 隐形热区
- 贺卡加「长按图片保存到相册」提示，仅触屏显示（`@media (hover:none) and (pointer:coarse)`）

否决并给出替代：
- 「`.brand-name` 设 34vw」→ 实测 34vw 时顶栏会再次溢出（136+40+154+间距 > 390）
  实际改法：品牌名交给 flex 收缩（`min-width:0` + `max-width:none`），窄屏字号 16→15px
  实测 360 宽：`我的圣诞树` 75/75 不截断、`超级无敌圣诞树` 105→81 省略号、顶栏无溢出
- 「380 以下保留随机按钮」→ 采纳，但先把内距收紧（`.dock-mini` padding 8px、tab 8px、计数 38px）
  实测 360/390/414：`randomVisible: true`，`dockOverflow: false`

### 三、新增
- `og:image`（1200×630，81 KB jpg）+ og/twitter 全标签，index 与 view 都加
- `assets/og.jpg`：真机渲染的成品树（6 件挂饰 + Greeting 动作），左上角带品牌标题

### 回归
```
回归 ×2（线上）：tap=3  甩掉=2  reload=2  problems=0
worker 单测 13/13
```


---

## v310：作者名 + 贺卡页动作选择器 + 分享页动作标识

### 1. 作者名
`config.author.name = '我是DJ哇咔咔'`，分享页底部现在是「作者 我是DJ哇咔咔」。

> 顺带发现一个**假的乱码**：用 PowerShell 抓 `config.js` 时显示 `ææ¯DJ...`，
> 实际是缺少 charset 时按 Latin-1 解码导致的显示问题，按 UTF-8 重新解码后内容正确，**文件本身没问题**。

### 2. 「打招呼不播放」的排查结论
线上实测（4× CPU 降速 + 4G 限速）：

```
2s  { clip: "Greeting", running: true, time: 1.62 }
4s  { clip: "Greeting", running: true, time: 3.63 }
6s  { clip: "Greeting", running: true, time: 0.54 }   ← 循环
```
动作**确实在播**。最可能的情况是扫到了**改动动作之前生成的旧二维码**（旧快照里 action 是别的值）。
为了不再靠猜，分享页加了动作标识 `动作 · 打招呼 / 康康舞 …`，一眼就能对上。

### 3. 贺卡页加动作选择器（用户需求）
- 位置：贺卡预览下方、寄语上方，横向 8 个胶囊（待机 / 拳击舞 / 猩猩 / 扶额 / 秀肌 / 康康舞 / 傻舞 / 打招呼）
- 点选后：切动作 → 等 700ms → **按新动作重新拍一张** → 更新预览 → 收起旧的分享链接
- 文案提示「换动作会重新拍一张」，当前动作会自动滚进可视区

### 验证
```
选康康舞：active=cancan, clip=CanCan, 照片长度 519298 → 525474（确实重拍）
toast：换成「康康舞」并重新拍了一张
分享页：动作 · 康康舞 | clip=CanCan | running=true | 作者 我是DJ哇咔咔
回归 ×2：tap=3 甩掉=2 reload=2 problems=0
```


---

## v320：打招呼「看着没动作」的真因——不是不循环，是片段结尾静止

### 排查
用户猜"是不是不循环"。实测否定：

```
loop = 2201 (THREE.LoopRepeat), duration = 5.1, running = true
time: 4.99 → 1.9 → 3.91 → 0.81 → 2.82 → 4.82 → 1.73   （一直在绕，16 秒不中断）
```

但把手（`R_Hand`）的世界坐标按 0.1s 采样后，真相是**片段本身有静止尾巴**：

| 动作 | 时长 | 最后有效运动时刻 | 手在动的时间占比 | 结尾 6 段位移 |
|---|---|---|---|---|
| Greeting | 5.10s | 4.4s | **86%** | 0.004, 0.005, 0.002, **0, 0** |
| CanCan | 3.68s | 3.6s | 98% | 持续 0.03~0.07 |
| SillyDance | 5.43s | 5.4s | 99% | 持续 0.02~0.12 |
| Boxers | 9.87s | 9.8s | 99% | 持续 |

结论：Greeting 5.1s 里只有约 2s 在挥手，中段 2.4s 是 0.002~0.01 的微动（手机上看就是静止），最后 0.5s 完全不动。

### 修法
`CLIP_TRIM` 表 + `THREE.AnimationUtils.subclip()`，在注册 extra clips 时把尾巴剪掉：

```js
const CLIP_TRIM = { Greeting: { from: 0, to: 4.45 } };
```

**踩到一个坑**：一开始用 `raw.tracks[0].times.length` 估 fps，但 tracks[0] 是只有 2 帧的 `BoneRoot`，
`round(1/5.1)=0` → 裁切条件不成立，日志里看不到 trim。改成「取所有轨道里最多的帧数」才正确。

### 结果
```
[actions] trim Greeting 5.10 -> 4.43
greeting 时长 4.43s，activeRatio 0.86 → 0.99
末尾 6 段位移 0.037 / 0.042 / 0.051 / 0.04 / 0.025 / 0.015（不再归零）
编辑器与分享页同时生效
回归 ×2 全过
```


---

## v330：动作条箭头 / 不再每次重拍 / 引导重写 / 扫码加载优化

### 1. 贺卡动作条加左右箭头
桌面端没法横向滑动，所以在动作条两端加了 `‹ ›`（30px 外观 + 44px 热区），
滚到两端自动置灰，不可滚动时整组隐藏。

### 2. 换动作不再立刻重拍
之前每点一个动作就截一张，很晕。现在：
- 点动作 → 只切动作 + 提示「已选「傻舞」，点分享时按这个动作重拍」
- 点「分享这棵树」或「保存图片」时，若动作和当前照片不一致，才拍一次

实测：点动作前后 `cardPhotoLen` 不变（518510），分享后变成 516514。

### 3. 首访引导重写
从 3 步改成 **4 步**，把"点相机就是拍贺卡"讲明白：
① 换脸（并说明不上传原图）② 18 挂饰 / 10 动作 / 3 背景
③ 点相机 → 生成贺卡（可重拍、可换动作、可写寄语）④ 分享这棵树 → 二维码与只读分享

### 4. 扫码加载优化（实测字节）
| 项 | 优化前 | 优化后 |
|---|---|---|
| 主模型 | 2361 KB | **1772 KB**（2048² 贴图 → 1024²，`tools/shrink_tree_texture.py`） |
| SDF 碰撞体 | 501 KB（每次都下） | **0**（只读页不需要，`add()` 有 preset 时不做碰撞） |
| 动作包 | 773 KB（每次都下） | **0 或 773**（只有 Greeting/CanCan/SillyDance 才拉） |
| 模型被下载次数 | 2 次（`preload crossorigin` 与 XHR 不共享缓存） | **1 次** |
| 挂饰 | 串行 await，6 件 = 6 次串行 | **并发** |
| 首屏 | 纯转圈 | 模糊海报 + 真实字节进度条 |
| 回访 | `max-age=0, must-revalidate` | `_headers`：assets 86400s + SWR |

分享页实测（空闲动作）：**3.3 MB → 2.22 MB（−33%）**；打招呼：**4.1 MB → 2.99 MB（−27%）**。

### 验证
```
编辑器：ready / hasColliders=true / extra=4 / 8 个动作胶囊 / 贺卡可打开
分享页：78 骨骼 / 7 mesh / 贴图正常 / 2 件挂饰还原
回归 ×2：tap=3 甩掉=2 reload=2 problems=0
```


---

## v340：回滚模型 + 修人脸不显示 + 分享重拍修正

### 1. 模型回滚
把 2048² 贴图的原始 GLB 放回来了（`tools/backup/xmastree.glb.orig` → `assets/xmastree.glb`，2361 KB）。
1024 版本虽然省 589 KB，但用户反馈观感变差，回滚。
保留了其它不伤画质的优化：跳过 SDF、按需加载动作包、单次下载、缓存头、海报 + 进度条。

### 2. 人脸不显示（真因）
- 裁切是 **512×512**，保存成 **PNG** → base64 通常 **400~800 KB**
- 服务端 `maxFace` 上限 **220,000 字符** → 超了就直接置空 → 分享页没有脸

修法：
- `useFace()` 改成 `toDataURL('image/jpeg', 0.86)`（512px 人脸 ≈ 40~60 KB）
- `prepareFaceForShare()`：老数据若是超大 PNG，分享前现场重压到 384px JPEG
- 两端 `maxFace` 提到 **420,000**

验证：塞了一张 536 KB 的 PNG 脸 → 分享后服务端存的是 50 KB JPEG → 分享页 `faceMaterial.map` 存在、截图上脸正常显示。

### 3. 分享时「又重拍」修正
之前的策略是「动作变了就在分享时重拍」，用户不接受。现在：
- **照片就是打开贺卡时拍的那一张，换动作不重拍、分享也不重拍**
- 动作只影响「扫码后树跳什么」
- 想按新动作换姿势，点动作条下面新增的「点这里按当前动作重拍」

实测（`__TREE_ME__.cardDebug()`）：
```
打开贺卡   photoLen 522110  reshoots 0
换动作      photoLen 522110  reshoots 0   ← 不变
分享        photoLen 522110  reshoots 0   ← 不变，只多了二维码
点重拍      photoLen 522214  photoAction=cancan
```

### 4. 全量静态检查
- 9 个 JS 模块语法：全 OK
- DOM ID 引用 vs HTML：0 缺失（`bgUploadBtn/bgFileInput/bgClearBtn` 是 JS 动态生成的，已确认有守卫）
- 静态资源引用：0 缺失（`thumbs/${o.id}.webp` 是模板字符串，误报）
- catalog 18 件挂饰 vs 18 个 GLB：一致
- 回归 ×2：problems=0


---

## v350：手机扫码「连不上服务器」——改成同源接口

### 真因
页面在 `friendmas-tree.pages.dev`，接口在 `tree-me.l1530572519.workers.dev`。
国内网络里 `workers.dev` 经常连不通，而 `pages.dev` 能开 —— 于是页面能显示、`fetch` 失败，
前端就进了 `fail('连不上服务器')` 分支。

### 修法：Pages Function 同源代理
新增 `functions/api/[[path]].js`：把 `/api/*` 转发给 Worker（Cloudflare 内部调用，快且不跨境）。

```js
const target = new URL(url.pathname + url.search, 'https://tree-me.l1530572519.workers.dev');
return fetch(new Request(target, init));
```

- `config.shareApi = ''` → 前端所有请求都是同源 `/api/*`
- 顺手把真实客户端 IP 用 `X-Client-IP` 透传给 Worker，否则代理后所有人共用一份配额

### 验证（抓的是浏览器真实请求）
```
编辑器分享：只请求 https://friendmas-tree.pages.dev/api/trees        touchedWorkersDev: false
分享页读取：只请求 https://friendmas-tree.pages.dev/api/trees/<id>    touchedWorkersDev: false
同源 POST  → 201 {"id":"...","url":"https://friendmas-tree.pages.dev/view?id=..."}
同源 GET   → 200 {"trees":0}
页面里已无 workers.dev 引用
回归 ×2：problems=0
```

**手机上现在只需要访问 pages.dev 一个域名。**


---

## v360：修「扫码后穿模」

### 真因（两层）
1. **上一版为省 501KB，我在只读页跳过了 SDF**（`__TREE_READONLY` 分支）。
   没有碰撞体，挂饰的软绳就会甩进树里 —— 这就是穿模。
2. 恢复 SDF 之后仍然穿模，因为 **`view.html` 里的版本号还是 `view-main.js?v=6`**，
   浏览器/边缘缓存拿着旧模块 → 旧模块又去 import 旧版 tree3d（跳过 SDF）。
   **版本号没跟上，等于修复没上线。**

### 修法
- 只读页恢复 `loadSdfBands()`（碰撞体必须有）
- `view.html` 版本号 6 → 7（`view-main.js` / `view.css` / `style.css` 一起）
- 新增 `tools/bump-version.mjs`：以后改 `js/` 或 `css/` 后跑一次，自动把所有 `?v=` 递增，
  避免再出现「代码改了但线上还是旧的」

### 验证
```
分享页 colliders: false → true
挂饰穿透值：全部 0（贴面，不再陷入树里）
截图：挂饰在叶面上
回归 ×2：problems=0
```
代价：只读页多下 502 KB 的 SDF。取舍是「不穿模」优先。


---

## v370：分享出去的树「挂饰没了」

### 真因
刷新页面后挂饰是**异步逐件复原**的：`restoreOrnaments()` 先把 `state.ornaments` 清空，
再一条条 `await api.add()`。实测 `tree3d:ready` 那一刻只恢复了 **1 / 5** 件。
用户手快，在复原完成前点「拍贺卡 / 分享」，`orn.list()` 里就只有 1 件甚至 0 件 —— 传上去的树自然没挂饰。

### 修法
1. **复原改成并发**：`Promise.all(saved.map(...))`，6 件挂饰从 6 次串行往返变成 1 次。
   实测刷新后打开贺卡 410ms 内 `list` 已经是 5/5。
2. **分享/拍照前等复原完成**：新增 `whenOrnamentsSettled()`（最多等 8s），
   拍照时若还在复原会提示「正在把挂饰摆好…」。

### 验证
```
刷新后立刻分享：listAtOpen 5 / stored 5（修复前 ready 时只有 1）
分享页：count 5、colliders true、穿透值全 0
回归 ×2：problems=0
```

### 顺手修的工具 bug
`tools/bump-version.mjs` 里 `new URL('..')` 已自带斜杠，再套 `dirname()` 会退到上级目录，
导致版本号没递增（本轮又差点因此发出旧缓存）。已修，现在会一次性把所有 `?v=` 加一。


---

## v380：挂饰其实在，只是在树背面

### 排查
分享页 `count: 5`、`visible: true`、`scale: 1`，但画面上一个都看不到。打了坐标才明白：

```
相机位置 z = +2.93
5 件挂饰世界坐标 z = -0.14 ~ -0.17   ← 全在树背面，被树挡住
```

创建者挂饰时把树转过去过，分享页却**每次都用默认正面视角** —— 所以看起来「挂饰没了」。

### 修法：把创建者视角存进快照
- `tree3d` 新增 `getView() / setView()`（azimuth / polar / distance / target）
- 分享 payload 带上 `view`
- Worker / Node 服务端校验并保存 `view`（角度、距离、目标点都做范围限制）
- 分享页 `ready` 之后先 `setView(snap.view)`，再展示

### 另加两个可自查的点
- 分享页页脚现在显示 **「动作 · 打招呼 · 挂饰 5 件」**，一眼能看出数据里到底有没有挂饰
- 一件挂饰都没有时，点分享会提示「这棵树还没挂饰，分享出去是空的」

### 验证
```
作者视角：azimuth 3.1416 / polar 1.35 / distance 2.9
快照保存：azimuth 3.1416 / polar 1.35 / distance 3.147
分享页：  azimuth -3.1416 / polar 1.35 → 同一侧
visibleOnScreen: 5 / 5
回归 ×2：problems=0
```


---

## v390：点分享没有二维码

### 两个叠加的原因
1. **代码 bug**：我在分享按钮里引用了 `ornamentsForShare`，但那只是 `ensureShare()` 的局部变量
   → `ReferenceError` → 分享流程直接中断，`makePostcard` 根本没执行，二维码自然没有。
   （上一轮同类错误是 `faceForShare`，这次又犯了一次，已加 catch 兜底。）
2. **部署静默失败**：修复后重新部署时，wrangler 输出 `fetch failed`（网络到 Cloudflare 断了），
   而我用 `Select-String 'complete'` 过滤输出，把失败信息吞掉了 —— 线上一直跑着带 bug 的旧版本，
   所以「修了也还是没二维码」。

### 修法
- 用 `window.__lastShareOrn.sent` 代替局部变量
- 分享按钮加 `catch`，任何异常都会 toast「生成分享图时出错了，再试一次」
- 部署改成**带失败检测的重试循环**（最多 4 次），并且部署后用线上文件内容反查版本是否真的更新
- 顺手把过时文案「点分享时按这个动作重拍」改成「扫码时树会跳这个动作」

### 验证
```
/api/trees 201，无异常
照片 728718 → 733054 字节（二维码加上了）
toast：分享图已生成 · 右下角二维码可以扫
线上 app-main?v=77 含新代码 ✓
回归 ×2：problems=0
```


---

## v400：review 提的 6 处收尾

### 1. 分享页海报 404
`css/view.css` 的 `url("./assets/og.jpg")` 会解析成 `/css/assets/og.jpg`（404），改 `../assets/og.jpg`。
验证：分享页 `fetch('./assets/og.jpg')` → **200**，网络面板无 4xx。

### 2. 分享页 3D 引擎版本滞后
`js/view-main.js` 的 `import('./tree3d-main.js?v=140')` 落后主页（144）。改成 145 并同步。
另外把 `js/view-main.js`、`js/app-main.js` 加进 `tools/bump-version.mjs` 的处理列表，
以后 bump 会连模块内部 import 一起加。

### 3. 只转角度重分享仍被去重
服务端 `sig` 没带 `snap.view`，10 分钟内转个角度再分享会拿回旧视角。
已加入 Worker 与 Node 两端签名。
**同时补了客户端 `shareSignature()`**（reviewer 没提但必须改：本地缓存会直接复用旧链接，根本不会发请求）。
验证：只转角度再分享 → 新 id（`e7qf96zdw`），sig 里的视角从 `0.30,1.37,3.25` 变成 `2.20,1.25,3.70`。

### 4. 重复的 twitter:card
`index.html` 同时有 `summary_large_image` 和后面的 `summary`，后者覆盖前者。已删后者。
验证：线上只剩 1 个，内容 `summary_large_image`。

### 5. 动作条箭头初始状态
`renderCardActions()` 末尾补 `requestAnimationFrame(updateCardArrowState)`。
验证：打开贺卡瞬间 `prevDisabled=true, nextDisabled=false`，不需要先点一下才正确。

### 6. 「10 个动作」→「8 个动作」
`index.html`（og 描述）与 `manifest.webmanifest` 同步改为 8。

### 回归
```
线上 6 项逐条验证通过；无 4xx/5xx，无异常
回归 ×2：tap=3 甩掉=2 reload=2 problems=0
```


---

## v410：按真实动线重排 P0 + P1（交互顺序与提示时机）

### P0-1 贺卡：所见即所得 + 提示时机
- **寄语实时进图**：输入防抖 350ms → 用当前寄重重绘预览（已生成过二维码的，重绘时保留二维码）
- **「长按保存」只在成品后出现**：生成前隐藏，生成后显示并给预览图加 420ms 闪光，明确「图变了」
- **两段式按钮**：
  - 未生成：主按钮满宽「生成二维码贺卡」+ 次按钮「只保存无二维码静图」
  - 已生成：主按钮变「保存分享图」+ 次按钮变「复制分享链接」（顺手隐藏重复的第二个复制按钮）
- **重拍按钮默认隐藏**，只有 `state.action !== cardPhotoAction` 才出现，文案带动作名：`把照片也换成「康康舞」姿势`
- 去掉「不扣次数」；底部按钮改名「返回继续调整角度或挂饰」

### P0-2 换脸：两段式渐进展开
- 未选照片：只显示大上传区（＋图标 +「点这里选一张正面照」+ 隐私说明），缩放条与五官变形区**隐藏**
- 选完照片：控件淡入展开，按钮变「重选照片」+「应用到树上」
- 新增「恢复默认小树脸」（已有脸时出现）
- 应用后如果还没挂饰 → Toast「脸换好了！试着拖几个挂饰到树上」

### P1 情境提示
- 顶栏操作说明与引导底部文案按 `pointer: coarse` 切换（原来写死桌面版）
- 挂到**第 2 件**时一次性提示「按住可以换位置，拖出树外就甩掉」
- 有脸 + 挂满 **3 件**时，相机按钮暖金呼吸 3 次 + 提示「已经很出片了！点右上角相机生成专属贺卡」
- 上传自定义背景时说明「仅本地贺卡生效，扫码页显示雪夜」

### P1 分享页
- 加载完成后浮出「拖动可 360° 看看这棵树」，3.5s 或一碰屏幕淡出
- CTA 文案改为「把我的脸也种上去 →」

### 其它
- 顶栏加载器补上进度条（与分享页一致）
- 首访引导压缩为 3 行短句 + 双按钮：「先换一张脸」/「先自己逛逛」，主按钮直接进换脸
- 统一部分 Toast 去掉末尾句号

### 验证（线上真机视口）
```
引导：3 步、双按钮、点「先换一张脸」→ 换脸弹窗空态（控件隐藏、按钮写「从相册选照片」）
挂饰：第 1 件普通提示 / 第 2 件出「挪·甩」提示 / 第 3 件带动作名
贺卡：未生成＝生成二维码贺卡＋只保存静图；换动作后重拍按钮出现且文案含动作名；
      写寄语后预览变化；生成后＝保存分享图＋复制分享链接，长按提示出现，闪光动画触发
分享页：提示浮出并在 4s 后消失；CTA「把我的脸也种上去」
无 4xx/5xx、无 JS 异常；回归 ×2 problems=0
```


---

## v420：修「图和码对不上」的 5 个真 bug + 一批低成本交互

### 确定的 bug（全部修复并线上验证）
1. **生成后改寄语/动作 → 图和码会分手**
   现在任何修改都会 `invalidateQr()`：主按钮退回「生成二维码贺卡」，预览重绘成不带码的版本，旧结果行收起。
   验证：生成后改寄语 → 按钮回到「生成二维码贺卡」、长按提示隐藏、结果行隐藏。
2. **只挪挂饰位置再分享，朋友看到旧位置**
   客户端 `shareSignature()` 只记了 `id:uid`，没记挂点。现在把挂点坐标一起放进签名（服务端签名本来就有）。
3. **寄语刷新就没了**
   `saveState()` 增加 `blessing` 字段。验证：写入「新寄语」→ 刷新后 `localStorage` 里仍是「新寄语」。
4. **桌面端舞台提示为空**
   `#stageHint` 之前只给粗指针赋值。现在两端都赋值：
   桌面「拖动转树 · 滚轮缩放 · 双击复位」/ 手机「单指转树 · 双指缩放 · 双击复位」。
   另外修了判定：`(hover: none) and (pointer: coarse)`，避免触屏笔记本（maxTouchPoints>0）被当成手机。
5. **首访弹窗「四步」对不上三步**
   文案改「三步」；徽标（第一次来？）在从帮助入口打开时隐藏。

### 交互改进
- **引导等树装好再弹**：监听 `tree3d:ready`（6s 兜底），不再盖住加载界面
- **贺卡规格行常驻**：`这张照片：打招呼　·　扫码看到的动作：康康舞`，不一致时标红；
  「把照片也换成…」按钮仍只在动作不一致时出现
- **清空二次确认**：第一次点变「再点一次清空」（2.6s 后自动还原），再点才执行
- **相机呼吸条件放宽**：有脸或已挂 1 件就提示，不再卡 3 件
- **换脸默认不搞怪**：三个变形默认关闭，区块改名「要不要搞怪一点」，主按钮「用这张脸」
- **分享页署名**：`作者 · 名字` → `用 TREE ME 做的 · 名字`，不再抢树主人的名字

### 这轮没做的（说明）
- 货架拖拽重做（离开卡片再判定、绕开横向滚动抢前 12px）——要改指针状态机，必须配合真机手势回归，单独一轮做
- 挂饰「圣诞 / 朋友」分组 + note 文案 + 动作剪影 —— 涉及目录与缩略图生成，工作量大于这一轮
- 双指只缩放、摇一摇（`wind()` 已就绪）—— 同上，需要真机手感调校

### 回归
```
线上：规格行 / 作废 / 持久化 / 桌面提示 / 清空二次确认 / 帮助徽标 全部通过；无异常
回归 ×2：problems=0
```


---

## v430：摇一摇 + 双指只缩放 + 回到树前

### 1. 双指只缩放
`controls.enablePan = false`（仅粗指针设备），双指从 DOLLY_PAN 退化成纯缩放，
桌面右键平移保留。
验证：手机模拟下 `enablePan: false`，桌面 `true`。

### 2. 回到树前
- `tree3d` 新增 `treeNdc()`（把模型包围盒中心投影到 NDC）
- 每 400ms 检查一次，偏离超过 `|x|>0.34` 或 `|y|>0.62` 就浮出「回到树前」按钮，点击 `resetView()`
- 验证：推走后按钮出现；点击后 `ndc x=0.024 y=0.142`（回正）、按钮自动收起

### 3. 摇一摇
`ornWind()` 早就写好了，但一直没接。现在：
- 监听 `devicemotion`，加速度突变 > 16 m/s²、1.2s 冷却 → `ornaments.wind(±0.42, 0.05, ±0.22)`
- 伴随一声音效 + 星星粒子 + 9 秒限流 Toast「摇一摇，挂饰全在晃」
- iOS 13+ 的 `requestPermission()` 在第一次触摸时申请；**监听本身先无条件挂上**（没授权时浏览器不投递事件，无害）

**踩的两个坑**：
1. `wind()` 挂在 `tree3dOrnaments` 上，不在 `tree3dMain` 上 —— 第一版接错对象，静默不生效
2. `tree3dOrnaments` 是模块**末尾**才赋值的，`tree3d:ready` 触发时它还不在 → 初始化直接 return
   现在加了 200ms×25 的重试
3. `DeviceMotionEvent.requestPermission` 存在但拒绝（桌面 Chrome）时，旧逻辑永远不挂监听
   → 改成「先挂监听，再申请权限」

### 验证
```
手机模拟：enablePan=false、wind 调用 1 次、摇一摇 Toast
回到树前：推走 → 出现 → 点击 → NDC 回正 → 自动收起
无 JS 异常；回归 ×2 problems=0
```


---

## v431：平移改回来

上一版把手机双指改成了「只缩放」，用户反馈还是需要平移。

- 移除 `controls.enablePan = false`，双指恢复「缩放 + 平移」
- 保留「回到树前」按钮：树被推歪时一键复位，正好补上平移带来的副作用
- 保留摇一摇

验证：手机模拟下 `enablePan: true`、`touches.TWO = DOLLY_PAN`、回复按钮仍在；回归 ×2 problems=0


---

## v440：返回误弹回 / 品牌头像 / 分享页作者区

### 1. 「返回继续调整角度或挂饰」会瞬间弹回贺卡
旧实现是「关掉弹窗 → 200ms 后自动点相机」，所以看起来像闪回。
现在只关闭弹窗并提示「回到装饰界面，调整好再点右上角相机」。
验证：点返回后 `cardModal.hidden === true`，不再重开。

### 2. 左上角图标改成用户的脸
`.brand-mark` 里换成 `<img id="brandFace">` + 星星图标；
`renderFace()` 里同步：有脸就显示脸（圆形裁切 + 暖金描边），没脸回落到星星。
验证：应用一张测试脸后 `is-face: true`、`img.src` 是 faceData。

### 3. 说明书补「可以改名字」
首访引导第一步改为「点右上角红色笑脸；点左上角树名可以改名字」。

### 4. 分享页作者区重做
- 左上角：**作者头像（38px 圆形）+ 树名 + 「为作者打赏」**
- 右上角：**GitHub** 按钮（`config.author.github` 占位 `https://github.com/`）
- 去掉原来底部「作者 · 名字」那一行（会和树主人抢名字）
- 打赏未配置时点击提示「打赏码还在准备，先谢谢你」，不会跳空白页
- 头像 `assets/author.jpg`（256×256，13.6 KB）由用户提供的图裁成

配置项（`js/config.js`）：
```js
author: {
  name: '我是DJ哇咔咔',
  url: 'https://mp.weixin.qq.com/s/...',
  avatar: './assets/author.jpg',
  tip: '',                        // 打赏链接，留空=点击提示
  github: 'https://github.com/',  // TODO 换成真实仓库
}
```

### 验证
```
品牌头像：is-face=true；返回按钮：只关闭不重开（cardModal.hidden=true）
分享页：avatar 显示 author.jpg、为作者打赏可点、GitHub 可见、无 4xx
回归 ×2：problems=0
```


---

## v460：银河战舰 / 木质回滚 / 实体贺卡长图

- 挂饰改名：小情绪→屎、土豆脸→帅哥鸡块、猫哥→毛哥
- 彩蛋：寄语含 12138 连点 `i` 三次 → 震动 + 「银河战舰开始轰鸣」→ 解锁 `galaxy` 背景与「银河战舰成员」标签
- 互动框试过木质 + 彩色灯带，用户反馈后**已回滚**为原来的奶油纸感
- 游戏界面（说明弹窗底部）新增 `为作者打赏 · GitHub · 我是DJ哇咔咔`
- 分享图重做为 **1080×2020 长图**：上半木画框、下半实体贺卡（`card-bg.webp`，透明 67 KB）
- 贺卡寄语居中，二维码在署名区，左侧「扫码看你的专属圣诞树 / SCAN TO SEE MY TREE」
- 扫码页底部加同款贺卡：可拖动（pointer + 惯性 + 倾斜 + 回弹），尺寸 300×193
- 新增 `STATE-FOR-AI.md`：交接说明


---

## v470：上线前三处「会出事」的修复

### 1. 分享页看到的不是贺卡上那棵树
单指转的是**模型自身**（`model.rotation.y = spin`），但快照只存了相机。
→ `getView()` 现在带 `spin`，`setView()` 会一起恢复；Worker / Node 的 view 校验也放行 `spin`。
→ 分享页**去掉 120ms / 600ms 的无条件 `resetView()`**，只有快照没有视角时才回默认取景。
验证：作者 `spin=1.9` → 快照 `1.9` → 扫码页 `1.9` ✓

### 2. 挪了挂饰仍发旧链接
客户端签名以前只有 `id:uid`。
→ 现在带**骨骼名 + 挂点坐标 + 脸的哈希**：
`["bell:o_xxx:Spine02:0.044,0.184,-0.170"]`，脸用 djb2 哈希而非长度。

### 3. 配额可被伪造 IP 绕过
Worker 以前无条件相信 `X-Client-IP`。
→ Pages Function 转发时带 `X-Tree-Proxy: <token>`，Worker 只在令牌匹配时才用 `X-Client-IP`，否则用 `CF-Connecting-IP`。
验证：14 个不同伪造 IP 的请求，第 13 个开始 429 ✓

### 顺手修掉
- 分享页「寄语显示两遍」：删掉底栏 `#viewBlessing`，只保留可拖动贺卡
- `.gift-text` 去掉中文伪斜体，删两条重复规则
- `view-main.js` 清理 3 个已删元素的引用（`viewBadge` / `authorLink` / `authorName`）
- `showAuthor` 只读站点配置，不被快照的作者字段覆盖
- `.assetsignore` 加 `docs/**`
- 挂饰文案：18 件 → **13 件（含隐藏彩蛋）**
- **浏览数不再写 D1**（免费额度 10 万行/天，转发高峰会挤掉新建树的写入）


---

## v480：挂饰消失的真凶（异步竞态）

### 根因
`model.glb` 加载完立刻 `loaded = true`（`api.ready` 变 true），而 **`boneMap` 要等 501KB 的 SDF 下完、
`buildAnchorPool()` 执行后才填充**。分享页看到 `api.ready` 就立刻 `api.add()`，
`resolveAnchor()` 里 `boneMap[preset.bone]` 为空 → 返回 `null` → 挂饰被静默丢弃（无报错）。

### 修法
1. **骨骼表提前填充**：模型加载回调里 `model.updateMatrixWorld(true)` 后立刻
   `model.traverse(o => { if (o.isBone) boneMap[o.name] = o })`，早于 `loaded = true`。
2. **分享页等 `tree3d:ready`** 再还原挂饰（SDF + 锚点池就绪），9 秒兜底；并记录 `window.__restoredOrn` 便于排查。
3. **编辑器随机挂**：`addOrnament` 无 preset 时 `await waitAnchors(8000)`，不会退化成固定锚点。

### 顺带修的真 bug
- `is-entering` 类一直没移除，`is-hint` 结束后动画名切回 `gift-in`，卡片会**重新从 opacity:0 播一遍**，
  看起来像「贺卡突然变半透明/发糊」。现在入场 700ms 后摘掉 `is-entering`。
- 贺卡图换回 **1600px WebP q95（241 KB）**，不再腐蚀边缘，清晰度提升明显。
- 贺卡下移到底部（`bottom: 118px`，268×174），不再压住树身；加「按住可以拖动这张贺卡」提示与上浮微动画。
- 分享页 `refit` 在 v470 已是「有视角就不复位」，本次确认线上生效。

### 验证（150 KB/s 限速模拟）
```
挂饰 3/3 还原（restored 3），spin 0，__tree3dReady true
卡片 opacity 1、背景图加载、z-index 14 在 canvas 之上
touch 拖动：transform 正常变化
回归 ×2：problems=0
```


---

## v500：ready 标志位 + 全站去 AI 味文案

### 1. 修 `__tree3dReady` 漏置位（1 行）
`tree3d-main.js` 派发 `tree3d:ready` 前现在先 `window.__tree3dReady = true`。
否则回访用户缓存命中、事件在 150ms 轮询间隙里触发时，分享页会漏接，白等 9 秒才挂饰。

### 2. 文案按「微信群法则」重写

| 位置 | 改前 | 改后 |
|---|---|---|
| 首访标题 | 这棵树，等你来装扮 | 弄一棵你的圣诞树 |
| 首访副标题 | 三步做完，就能生成一张带二维码的圣诞贺卡发给朋友。 | 换脸、挂东西、发给朋友，一分钟搞定 |
| 加载副标题 | 骨架 / 动作 / 材质 | 加载中… |
| 换脸隐私 | 裁切和变形都在本地完成，不上传原图；只有你主动生成二维码贺卡时…… | 原图不会上传，只有生成分享码时才会存裁好的小脸 |
| 贺卡副标题 | 已定格当下画面，可直接保存或分享给朋友。 | 拍好了，可以写句话再发给朋友 |
| 分享说明 | 点「生成二维码贺卡」会发生三件事：1…2…3…—— | 会生成一张带二维码的图。朋友扫码能 360° 看你的树，但动不了你的挂饰。 |
| 挂满提示 | 已经很出片了！点右上角相机生成专属贺卡 | 差不多了，点右上角相机就能拍贺卡 |
| 报错 | 服务器打了个喷嚏，过一会儿再试试。 | 刚才没连上，刷新试试 |
| 分享页加载 | 正在把这棵树搬过来 | 正在打开… |
| 分享页 CTA | 把我的脸也种上去 | 我也做一个 |

禁词清理：`专属 / 定格 / 当下 / 装扮 / 出片 / 打了个喷嚏 / 发生三件事 / ——` 在页面文案中已全部清零
（仅剩代码注释里的一个破折号）。

### 验证
```
线上：首访标题「弄一棵你的圣诞树」、加载「加载中…」、CTA「我也做一个」
      tree3d 已含 __tree3dReady = true
回归 ×2：problems=0
```


---

## v510：改名 BE TREE MY FRIEND + 令牌收进 Secret

### 1. 产品改名
- `<title>` / `og:title` / manifest / 分享页标题 / 长图标题 全部改为 **BE TREE MY FRIEND**
- 长图顶部字号从 74px 调到 46px + 字距，一行放得下
- 卡面左下角署名同步

### 2. 制作界面加了作者入口
- 顶栏新增 **GitHub 图标按钮**（octocat），直接跳仓库
- 说明弹窗底部：`为作者打赏 · [图标] GitHub · 我是DJ哇咔咔`

### 3. 配额令牌不再进仓库
- `wrangler.toml` 里的明文 `PROXY_TOKEN` 已删除，改存 **Worker Secret**
- Pages 项目的环境变量（secret_text）里存同一个值，Pages Function 通过 `context.env.PROXY_TOKEN` 读取
- 仓库里搜不到旧令牌（`git grep` 为空）
- 验证：pages.dev 代理建树 201；伪造 `X-Client-IP` 且不带令牌 → 第 13 次仍是 429

### 4. 贺卡图改用白底版
- 不再用抠图（透明版边缘有白点）
- 把棋盘格替换成纯白，按暖色卡面裁边，存 **1600×1050 JPEG / 243 KB**


---

## v520：作者链接挪到左上角 + 去掉底栏灯带

- 左上角 `MY TREE` 下方并排显示 **打赏 · 🐙 GitHub**（11.5px，nowrap，两行不会折行）
- 顶栏重复的 GitHub 图标按钮已移除，避免同一入口出现两次
- 互动栏上方的灯带（`.dock::before` 的径向渐变灯泡串）已删除，包括窄屏媒体查询里的覆盖
- 验证：`dock::before content: none`；两条链接 top 都是 57px（同一行）；回归 ×2 problems=0


---

## v530：左上角改成「头像 + 文字」两行 + 贺卡弹窗留白

### 左上角（对齐扫码页的信息层级）
- 品牌图标：星星 → **圣诞树**
- 第一行：圣诞树图标 + `MY TREE`（可点改名）
- 第二行：**作者头像（26px）+ 打赏作者**（15px，与 MY TREE 同字号）
- 第三行：**GitHub 黑圆图标（26px）+ GitHub**（同字号）
- 头像取 `config.author.avatar`，链接取 `author.tip` / `author.github`，缺失则整行隐藏

### 贺卡弹窗（手机端）
- 预览图 `max-height` 从 `min(58dvh,560px)` 收到 `min(52dvh,520px)`，并加 16px 下边距
- 新增 `@supports not (height: 1dvh)` 兜底 460px（旧 WebView 不支持 dvh 时不会撑高）
- `@media (max-height:700px)` 时收到 44dvh
- 动作条加上下内边距与 z-index，避免与上方内容视觉贴合

验证：360×640 / 375×667 / 390×844 三档，预览图与动作条 **overlap=0**；回归 ×2 problems=0


---

## v540：合并 Gemini 版本 + 按 craft floor 打磨

### 采纳
- 分享说明里**重复的三条列表**删掉（我上次改文案时漏掉的 `<ol>`，Gemini 抓到了）

### 不采纳
- 把左上角改成「胶囊标签」（18px 图标 + 11.5px 文字）：与需求「两行、图标和文字都和 MY TREE 一样大」冲突
- 它的基线是我 v520 的包，**把贺卡弹窗的防重叠修复覆盖掉了**，已保留我的版本

### 按 impeccable craft floor 补的
- 作者链接对比度 `0.56 → 0.78`（深色舞台上从约 6.7:1 提到约 10:1）
- 加 `:focus-visible` 焦点环与 hover 背景（键盘/触屏都有反馈）
- 行高 `min-height: 30px`，点击区比文字高，不改变视觉节奏
- 移动端图标与品牌标记统一 **23px**（桌面对齐 26px），三条左边缘齐平
- 圣诞树图标简化为 3 段树冠 + 树干，15px 下不再糊成一团

回归：tap=3 甩掉=2 reload=2 problems=0


---

## v550：作者胶囊移到右上角动作栏正下方（Gemini 结构）

- 采用 Gemini 的胶囊结构：`[头像] 打赏作者 ｜ [猫] GitHub`，17px 图标 / 11.5px 文字
- 位置改为 **右上角动作栏的正下方**，`width:100%` 与动作栏同宽，`justify-content:center` 居中
- 两个入口 `flex:1 1 0` 各占一半，视觉上等宽对称
- 左上角只留 `🌲 MY TREE 🎅`，头部高度回到一行
- 保留 v540 的焦点环与 hover；对比度 0.8

验证：动作栏宽 198px，胶囊宽 198px（差 0），中心偏差 0px，位于动作栏下方 6px
回归 ×2：problems=0


---

## v560：左上角与换脸按钮顶部对齐 + 放大一档

- `.topbar { align-items: flex-start }`：左上角不再被右侧两行内容顶到中线
- `.brand { min-height: 42px }`：与动作栏同高，两者中心都在 y=31
- 品牌标记 23 → **28px**（桌面 30px），图标 13 → 17px（桌面 18px）
- `MY TREE` 15 → **17px**（桌面 18px），编辑笔图标同步放大

实测：brand cy=31，faceBtn cy=31，actions cy=31 —— 三者同一条中线
回归 ×2：problems=0


---

## v580：站点改名 friendmas-tree

- 新建/启用 Cloudflare Pages 项目 **friendmas-tree**，线上地址变为 https://friendmas-tree.pages.dev
- - Worker `PUBLIC_ORIGIN` 改为新域名；`ALLOWED_ORIGIN` 同时允许两个域名
- 两个 Pages 项目的 `PROXY_TOKEN` 与 Worker Secret 同步换成新的随机值
- 扫码页树名移到**页面顶部正中**（实测水平偏移 0px）

验证：新域名建树 201、分享链接指向新域名、挂饰正常、树名居中


---

## v600：修「选了动作，分享出去变成待机」

### 复现与定位
`tree3d-main.js` 把「扶额（Facepalm）」设为只播一次，并监听 `finished`：

```js
if (e.action === clips.Facepalm) window.treeMeSetAction('idle');   // ← 这里
```

`treeMeSetAction` 就是 app-main 的 `setAction`，会改 `state.action` 并写存档。
实测轮询：点「扶额」后 **第 7 个 500ms 采样点**（约 3.5s，片段播完）存档里的 action 从
`facepalm` 变成 `idle` —— 所以只要写寄语超过 3.5 秒，分享出去的就是待机。

### 修法
`finished` 回调只把**画面**切回待机，不再动全局状态：

```js
playAction('idle');   // 视觉回待机，state.action 保持 facepalm
```

另外：同一个动作再点一次会**重播**（以前直接 return，没法二次预览）。

### 验证
```
采样 14 次：stored 始终 facepalm，play 在片段结束后变 Idle（预期）
端到端：等 6 秒再分享 → 快照 action = facepalm → 扫码页播放 Facepalm ✓
```

### 另外两条结论（不是 bug）
- **康康舞 / 傻舞 / 打招呼**：实测扫码页分别播放 CanCan / SillyDance / Greeting，
  额外动作包按需加载（6 个片段 vs 10 个），`pendingAction` 机制正常
- **「照片没重拍」**：贺卡里的动作条只决定「扫码后跳什么」，照片要另外点
  「把照片也换成「X」姿势」，这是设计如此，UI 上已有说明


---

## v610：扶额改循环 + 并发压测修两个真问题

### 1. 扶额改为循环
`ONE_SHOT` 清空（原 `Set(['Facepalm'])`）。扫 12 个采样点，7.2 秒后仍在播 `Facepalm`，状态保持 `facepalm`。

### 2. 并发去重失效（真 bug）
6 个完全相同的 POST 并发 → 生成了 **6 棵树**。原因：`SELECT ... WHERE sig` 再 `INSERT`，并发时谁都查不到。
修法：`sig` 上建 **UNIQUE 索引** + `INSERT OR IGNORE`，冲突时读回已有 id 复用。
实测：8 个相同并发 → **1 个 id**，7 个 `reused: true`；5 个不同 → 5 个唯一 id。

### 3. 配额被并发冲破（真 bug）
20 个不同 payload 并发 → **16 棵全部创建成功**（限制是 12/小时）。
第一版修法（插入后计数再撤回）反而更糟：20 个并发只活 1 个。
最终修法：**插入语句自带配额条件**（`INSERT ... SELECT ... WHERE (SELECT COUNT(*) …) < limit`），
`changes === 0` 时再判断是「超限」还是「重复」。
实测：顺序 15 次 → 12×201 + 3×429，库里正好 12 行；并发 20 个 → 12 创建 + 8 拒绝，库里 12 行。

### 并发测试汇总
```
并发 10 个不同 payload   → 201×10，10 个唯一 id
并发 8 个相同 payload    → 1 个 id（7 个 reused）
并发 40 次 GET           → 全 200，内容一致
并发 20 个（配额）        → 12 创建 / 8 拒，行数 12
3 个标签页同开一棵树      → 都是 5 件挂饰、CanCan、spin 1.1
429 时的 UI              → 内联提示 + Toast「同一网络一小时内最多 12 棵」
```
注：同一台机器 IPv4/IPv6 会算成两个配额桶，属预期。


---

## v620：取消个人限额 + 额度提醒 + 贺卡保管提醒

### 取消按 IP 的限额
删除 `perIpPerHour: 12` / `perIpPerDay: 30`，以及插入语句里的配额条件。
实测：同一 IP 连发 20 次 → 20×201（以前是 12 次后开始 429）。

### 站点额度保险丝（`DAILY_TREES`，默认 3000/天）
- 新建前查当天总数，超了返回 **503 `{ error: 'capacity', hint }`**
- `/api/stats` 现在返回 `{ trees, today, capacity, remaining, warn }`
- 贺卡弹窗打开时查一次，`warn` 为真就在卡片下方显示：
  「今天站里已经有 N 棵树了，额度快用完。做完先把图存下来。」
- 503 时的文案：「今天的树太多了，额度用完了，明天再来。你刚才做的那张图还在本地，可以先存下来。」
  —— 明确告诉用户图没白做（图片本来就在本地 canvas）

### 说明页新增提醒
三步下面加一块「提示」：
「贺卡和链接只保存在这台手机上。链接丢了就找不回来，生成之后记得先存图。」


---

## v630：去掉「·」参数面板腔 + 修三处上线前问题

### 1. 旧域名残留（真问题）
`index.html` 的 `og:url` / `og:image` / `twitter:image`、`view.html` 的 `og:image` / `twitter:image`
还指向 `tree-me.pages.dev`（已删除的站点），分享卡片会拿不到图。
全部换成 `friendmas-tree.pages.dev`，实测线上已无旧域名。

### 2. 手机端树名会撞头像（真问题）
`top: 22px` 让树名和「头像+作者」「GitHub」挤在同一行，名字长一点就叠字。
手机端改到 `top: 68px`（顶栏正下方），`max-width: 80vw`；桌面端保持顶部居中。
实测「超长名字测试圣诞树」不再与两侧重叠。

### 3. 弱网卡死
`view.html` 取快照的 `fetch` 加 `AbortSignal.timeout(12000)`，动态 `import` 包 try/catch，
失败时显示「模型没加载出来，刷新试试」而不是一直转圈。

### 4. 去掉「·」（这是全站最像 AI 的地方）
| 位置 | 之前 | 现在 |
|---|---|---|
| 扫码页状态 | `动作 · 拳击舞 · 挂饰 5 件` | `正在跳拳击舞，挂了 5 件` |
| 贺卡说明（相同） | `这张照片：X · 扫码看到的动作：X` | `照片和扫码都是「X」` |
| 贺卡说明（不同） | 同上 | `照片是「X」，扫码会跳「Y」` |
| 舞台提示 | `单指转树 · 双指缩放 · 双击复位` | `单指转树，双指缩放，双击复位` |
| 说明页底部 | `转树 · 双指缩放 · 双击复位` | `转树，双指缩放，双击复位` |
| 扫码页标题 | `看看这棵圣诞树 · TREE ME` | `看看这棵圣诞树 - BE TREE MY FRIEND` |

### 5. 文案再润
- 加载中：`正在装配圣诞树` → `正在种树…`
- 保管提醒：`贺卡和链接只保存在这台手机上。链接丢了就找不回来，生成之后记得先存图。`
  → `链接丢了就找不回来，生成完记得先把图存进相册。`
- 额度满：`今天的树太多了，额度用完了，明天再来。你刚才做的那张图还在本地…`
  → `今天种树的人太多，明天再来吧。刚才那张图可以先存进相册。`
- 额度预警：`今天站里已经有 N 棵树了，额度快用完…`
  → `今天已经种了 N 棵树，快到上限了，做完记得先存图`

### 6. D1 唯一索引确认
远端实测：`CREATE UNIQUE INDEX idx_trees_sig ON trees(sig)` 已生效（v610 迁移时手动 DROP + 重建过）。


---

## v640：扫码页三处（动作措辞 / 树名位置 / 操作提示）

### 1.「正在跳扶额」很怪
原来所有动作都套 `正在跳${名字}`，于是扶额、秀肌肉、学猩猩也变成「在跳舞」。
改成每个动作单独措辞：

| 动作 | 文案 |
|---|---|
| 待机 | 待机中 |
| 拳击舞 / 康康舞 / 傻舞 | 正在跳X |
| 打招呼 | 正在打招呼 |
| 学猩猩 | 在学猩猩 |
| 秀肌肉 | 在秀肌肉 |
| 扶额 | **在扶额** |

带挂饰时追加「，挂了 N 件」。实测：`在扶额，挂了 1 件`。

### 2. 树名放到「为作者打赏」同一行、水平居中
顶栏从 `flex` 两栏改成 `grid 1fr auto 1fr` 三栏（左作者 / 中树名 / 右 GitHub，
`align-items: end`），树名从 `position: absolute` 回到文档流。
实测：树名 bottom 与「为作者打赏」bottom 相差 1px，水平偏移 0。
名字过长时省略号截断（`max-width: 28vw`），不会压到作者名。

### 3. 提示语补上放大缩小
`拖动可 360° 看看这棵树` → **`双指放大缩小，单指拖动转着看`**，
显示时长 3.5s → 5.2s。
另外发现提示被贺卡盖住（`elementFromPoint` 返回 `giftCard`），
把 `z-index` 提到 30、位置上移到贺卡上方，现在真的看得见了。
