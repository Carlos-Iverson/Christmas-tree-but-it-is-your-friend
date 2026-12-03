# TREE ME — 3D only

整站只有一棵 Three.js 树。2D 版本（SVG 树服、SVG 挂饰、2D 贺卡、只读分享页、wzw 彩蛋）已于 2026-12-01 全部删除，备份在 `D:\ds_workspace\backups\tree-me-before-2d-purge-20261201-201128.zip`。

## Run

```powershell
cd D:\ds_workspace\tree-me
python -m http.server 8080
```

打开 `http://127.0.0.1:8080`。

## 结构

| 文件 | 职责 |
|---|---|
| `index.html` | 3D 舞台 + 脸部弹窗 + 身份 + 玩法说明 + 装饰台（背景 / 动作） |
| `js/tree3d-main.js` | Three.js 场景：GLB 装载、AnimationMixer、OrbitControls、实时人脸贴图 |
| `js/app-main.js` | 状态、主题、动作分发、人脸裁切与搞笑脸管线、雪花、toast、音效开关 |
| `js/face.js` | 纯 Canvas 2D 图像处理（裁切 / 五官形变 / 低多边形量化）——**它产出的是 3D 贴图，不是 2D 渲染** |
| `js/sound.js` | 全程序化 WebAudio 音效，无音频文件 |
| `js/config.js` | 部署配置（`shareApi` 目前未使用） |
| `js/qrcode.js` | 二维码库，留给将来的 3D 贺卡，当前页面未加载 |

## 3D 资产

- `assets/xmastree.glb` — 树（15,446 面 / 78 骨骼 / 6 条 Mixamo 动作）
- `assets/ornaments/*.glb` — 13 件挂饰模型，每件 400–1,200 面、1 材质、512 贴图（**尚未接入场景**）
- `assets/_ornament-variants/` — 备用的重复件（帽子和手套的额外版本）

## 动作

| UI | Clip |
|---|---|
| 待机 | Idle |
| 拳击舞 | Boxers |
| 猩猩 | Gorilla |
| 扶额 | Facepalm（单次，播完回 Idle） |
| 甩头 | Headbang |
| 秀肌 | ArmFlex |

## 人脸

`face.js` 把照片裁到 512 并做 40% 眼距形变，`app-main.js` 通过 `tree:face` 事件把 dataURL 交出去，`tree3d-main.js` 画成 768 的 CanvasTexture 贴到 `MAT_Face_Ball`。GLB 装载完成时还会读一次 `window.__treeFaceData`，避免先于事件到达的时序问题。

## 挂饰（v1 已完成）

- `js/catalog.js` — 13 件挂饰图鉴（id / 名称 / 缩略图）
- `js/tree3d-main.js` 里的 ornament 段 —— 挂点采样、Verlet 单摆、绳线、拾取、增删 API
- **挂点严格取树叶表面命中点**，绳子起点就在叶子上；锚点绑 `Hip / Spine01 / Spine02`，随动作走
- **物理**：Verlet + 绳长约束 + 55° 摆幅限幅；拖动改的是**树本身的旋转（转台 + 惯性）**，树动→骨骼动→挂点动→挂饰自然摆（实测甩动峰值 55°、静置 0.36°）
- **碰撞（A+C：分段 SDF 绑骨骼）**：`assets/xmastree-sdf-bones.bin`（188 KB）是 Blender 按高度切成 3 段、各用 `Hip / Spine01 / Spine02` 的**骨骼局部空间**烘焙的 3 张 SDF（`tools/bake_sdf_bones.py`）。几何刚性绑在骨骼上，所以形变跟得上；SDF 又能表达层与层之间的凹陷。轴心球碰撞体试过，等于把树当旋转实体，实测倾角 63–72°，弃用。
- **E：球面约束摆**：位置永远严格落在"以挂点为球心、绳长为半径"的球面上（实测拉伸 1.000），所以结构上不可能飞出去。碰撞求解也必须在球面上做——沿切向推，径向推会和绳长约束互相打架。
- **抗抖（关键）**：Verlet 的隐含速度是 `pos − prev`，如果约束修正没有从速度里扣掉，就会变成「推出去 → 弹回来 → 再推」的来回跳。做法是每帧用 `prev = pos_after_solve − 本帧意图位移` 反推，把约束修正完全排除出速度，再加一个单帧位移上限（绳长的 35%）。实测静置帧间位移 0.0003（树高 0.03%）。
- **放置不跳**：挂上去之前先跑 10 次约束求解到最终位置，再放进场景（否则头几帧会被碰撞推开，实测跳 0.044 → 0.0051）。拖动换位同理。
- **接触判定**：`CONTACT = 0.25`，允许包围球和叶子重叠掉 75% 半径。要求中心离叶面 ≥ 整个包围球半径，等于把挂饰举起来，实测把倾角顶到 57–85°。
- 实测：静置倾角 0–41°、间隙 ≥ 0；剧烈甩动时最大穿透 −0.0077（0.8% 树高）。
- **几何取舍（绕不过去）**：锥面上任意一点垂直下垂必定在树体内。只有三条路：绳子贴表面（挂饰被叶子挡住看不见）、挂点外推（绳子离叶面一点距离）、绳子外倾（碰撞顶到倾角 60°+）。现在选外推最小量，实测倾角 0–30°、穿透 0。
- **交互**：拖动空白处转树 / 拖动挂饰换枝头 / 点击挂饰取下（位移 < 6px 视为点击）
- 上限 24 件；存档 `localStorage.tree-me-v2.ornaments`，含 `{uid, id, anchor:{bone, local[3]}}`，拖动换位会回写

## 尚未完成

- 方向传感器与摇一摇（`window.tree3dOrnaments.wind(x,y,z)` 已就位，还没有输入源）
- 贺卡 / 二维码分享：2D 版已删，需要用 WebGL 快照重建
- `worker/` 后端仍在，但客户端不再调用；`worker/index.js` 里指向 `view.html` 的路径已失效
