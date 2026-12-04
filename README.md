# BE TREE MY FRIEND · 种一棵自己

把朋友的脸种到一棵会跳舞的 3D 圣诞树上，挂满整活挂饰，生成一张带二维码的贺卡。
扫码的人只能看、不能改 —— 但可以一键种一棵自己的。

**在线体验：[friendmas-tree.pages.dev](https://friendmas-tree.pages.dev)**

<p>
  <img src="docs/share.jpg" width="30%" alt="分享页" />
  <img src="docs/card.jpg" width="30%" alt="贺卡" />
  <img src="docs/editor.jpg" width="30%" alt="编辑页" />
</p>

---

## 下载 / Download

完整可部署包：**[BE TREE MY FRIEND v1.0.0](https://github.com/Carlos-Iverson/Christmas-tree-but-it-is-your-friend/releases/tag/v1.0.0)**（前端 + Pages Function + Worker + D1 schema，解压即部署）

## 它能做什么

- **换脸**：上传照片 → 拖动裁切 → 三个滑杆调五官（外星眼距 / 大鼻子 / 香肠嘴），全程在浏览器本地完成
- **18 件挂饰**：按住拖到树上，白色小点是落点；按住已挂的可以换枝头，拖出树外就甩掉
- **10 个动作**：待机 / 拳击舞 / 猩猩 / 扶额 / 秀肌 / 康康舞 / 傻舞 / 打招呼
- **3 套背景**：雪夜 / 暖屋 / 画册，也可以上传自己的图（仅本地贺卡生效）
- **摇一摇**：手机晃一下，所有挂饰一起荡
- **贺卡**：照片 + 寄语（≤50 字）+ 二维码，1080×1350，可直接保存
- **分享页**：`view.html?id=xxx` 只读，可拖动 360° 欣赏，作者署名与打赏入口

---

## 技术实现

整个项目**零构建、零框架**：原生 ES Module + importmap 加载 three.js，静态托管在 Cloudflare Pages。

| 模块 | 说明 |
|---|---|
| 3D | three.js；78 骨骼蒙皮树模型，10 个动画片段 |
| 物理 | 每件挂饰 = 4 节点软绳 + 刚体，4× 子步进 + Split Impulse |
| 碰撞 | 按骨骼分带的 3D SDF（体素化 + BFS 泛洪），烘焙进 `xmastree-sdf-bones.bin` |
| 挂点 | 网格三角形重心坐标绑定，模型动画/摆动时挂饰跟随骨骼 |
| 拖拽预览 | SDF Sphere Tracing 求交，实测单次 25ms → **0.4ms** |
| 分享 | Cloudflare Worker + D1 存快照；Pages Function 做同源代理，避免跨域与域名被墙 |

### 目录

```
index.html / view.html     编辑页 / 只读分享页
css/                       暖冬视觉系统（令牌 + 组件）
js/tree3d-main.js          场景、蒙皮、物理、SDF、拖拽
js/app-main.js             状态机、贺卡、分享、提示
js/view-main.js            分享页（只读回放）
worker/index.js            快照 API（D1）
functions/api/[[path]].js  Pages → Worker 同源代理
server/index.mjs           同一套接口的 Node 版（可跑在任何 VPS）
tools/                     建模与图片流水线（Blender / PIL 脚本）
```

---

## 本地跑起来

```bash
python -m http.server 8099 --bind 127.0.0.1
# 打开 http://127.0.0.1:8099
```

纯前端模式（`js/config.js` 里 `shareApi` 留空）可以换脸、装饰、保存无二维码贺卡；
二维码需要接口，见下一节。

### 部署（Cloudflare）

```bash
npm i -g wrangler
wrangler login
wrangler d1 create tree-me          # 把 database_id 填进 wrangler.toml
wrangler d1 execute tree-me --remote --file=./worker/schema.sql
wrangler deploy                     # 接口
wrangler pages deploy . --project-name tree-me   # 站点
```

也可以只用一台 VPS：`node server/index.mjs --port 8787`，静态与接口同源，不用 CORS。

---

## 说明

- 照片**不上传原图**：编辑时只在本地处理；只有点「生成二维码贺卡」时，才会把裁好的 512px 小脸随快照存进 D1
- 快照体积：不带脸约 26 KB，带脸约 80 KB；D1 免费额度 5 GB，约 6 万棵树
- 配额：不限制个人次数；只有站点日总量（默认 3000 棵/天）作为免费额度的保险丝，快到上限时页面会提示

## License

MIT（代码与挂饰模型）。树模型与 Mixamo 动画的授权说明见 [LICENSE](LICENSE) 末尾。
