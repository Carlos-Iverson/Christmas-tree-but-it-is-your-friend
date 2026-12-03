# BE TREE MY FRIEND · 交接说明（原名 TREE ME）（给接手的 AI / 开发者）

更新时间：2026-12-03

## 这个项目是什么

产品名：**BE TREE MY FRIEND**（旧名 TREE ME）。

一个圣诞树 UGC 小游戏：上传脸 → 种一棵会跳舞的 3D 树 → 挂饰（带软绳物理）→ 生成带二维码的贺卡长图 → 朋友扫码看只读的 3D 树。

- 线上：https://friendmas-tree.pages.dev
- 仓库：https://github.com/Carlos-Iverson/Christmas-tree-but-it-is-your-friend
- 技术栈：静态 HTML/CSS/原生 ES Module + three.js（importmap，无构建） + Cloudflare Pages + Pages Function（同源代理） + Worker + D1

## 目录结构

```
index.html              编辑页
view.html               只读分享页
css/style.css           编辑页样式（暖冬：espresso/brass/cream）
css/view.css            分享页样式
js/config.js            作者信息、接口地址（shareApi 留空 = 同源）
js/catalog.js           18 件挂饰定义（5 件 egg:true 是彩蛋）
js/app-main.js          编辑页状态机、贺卡、分享、提示
js/tree3d-main.js       3D 场景、蒙皮、软绳物理、SDF、拖拽
js/view-main.js         分享页（只读回放 + 可拖动贺卡）
js/face.js  js/sound.js js/qrcode.js
worker/index.js         快照 API（D1）
functions/api/[[path]].js  Pages → Worker 同源代理
server/index.mjs        同一套接口的 Node 版（可跑 VPS）
assets/ui/card-bg.webp  贺卡底图（透明，67 KB）
assets/ui/wood.jpg      长图里的木画框（62 KB）
assets/xmastree.glb     树模型（2.3 MB，78 骨骼，6 个动作）
assets/xmastree-actions.glb  追加动作（770 KB）
assets/xmastree-sdf-bones.bin 骨骼空间 SDF（用于碰撞）
tools/                  建模 / 图片 / 版本号脚本
docs/                   README 用的三张截图
```

## 关键实现要点（改动前必读）

1. **版本号**：所有 `js/`、`css/` 引用带 `?v=N`。改完必须跑
   `node tools/bump-version.mjs`（可带文件名只加一个），否则手机上是旧文件。
2. **物理**：每件挂饰 = 4 节点软绳 + 刚体，`SUBSTEPS` 子步进 + Split Impulse；
   碰撞用骨骼空间 SDF（`MIN_CLEARANCE 0.80`），在 `tree3d-main.js`。
3. **挂点**：`nextAnchor()` 现在**优先选朝镜头一侧**的锚点，否则新挂饰会落到树背面。
4. **分享快照**：payload 含 `name/theme/action/face/blessing/view/ornaments/author`；
   Worker 校验 theme ∈ `night|room|paper|galaxy`，face 上限 420 KB，签名含 view 和挂点，10 分钟去重。
5. **贺卡长图**：`makePostcard()` 输出 1080×2020，上半木画框 + 下半实体贺卡；
   贺卡底图用 `assets/ui/card-bg.webp`（透明），二维码画在署名区，旁边写「扫码看你的专属圣诞树」。
6. **扫码页**：`view-main.js` 读快照 → 恢复创建者视角（`setView`）→ 底部浮出可拖动贺卡
   （pointer + 惯性 + 倾斜 + 边界回弹，纯 transform）。
7. **彩蛋**：寄语含 `12138` 后连点贺卡弹窗里的 `i` 三次 → 屏幕震动 + 「银河战舰开始轰鸣」
   → 解锁 `galaxy` 背景和「银河战舰成员」这个 dock 标签（5 个朋友头像）。

## 本地跑

```bash
python -m http.server 8099 --bind 127.0.0.1
# http://127.0.0.1:8099
```

纯前端模式可换脸、挂饰、存无二维码贺卡；二维码需要接口。

## 部署

```bash
node tools/bump-version.mjs          # 1. 先递增版本号
wrangler deploy                      # 2. 接口（改了 worker/ 才需要）
wrangler pages deploy <dist> --project-name tree-me --branch main --commit-dirty=true
```

`<dist>` 是包含 `index.html / view.html / js / css / assets / functions` 的目录。
**部署后要反查线上文件内容确认真的更新了**（曾经因为网络 `fetch failed` 静默失败，白等几轮）。

## 当前状态

- 主流程完整：换脸 → 挂饰（拖/点/甩掉）→ 动作 → 背景 → 贺卡长图 → 扫码 → 分享页
- 手势：单指转树、双指缩放+平移、双击复位、摇一摇（`ornaments.wind`）
- 回归脚本：`preview/verify-fixes.mjs`（未打包，依赖本机 headless Edge + CDP）

## 待办 / 可继续做的

1. 挂饰分「圣诞 / 朋友」两组，朋友组默认收起
2. 动作按钮用定格剪影代替 ◡ ✦ ⊙ 这类符号
3. 货架拖拽判定优化（离开卡片再进入拖放，别和横向滚动抢前 12px）
4. 分享长图再出一版 1:1 方版给朋友圈
5. `config.js` 里 `author.tip` 目前指向公众号文章，可换成赞赏码图片
