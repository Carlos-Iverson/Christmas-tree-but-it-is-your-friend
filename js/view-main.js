/**
 * TREE ME — read-only share viewer.
 *
 * Reads ?id= from the URL, pulls the snapshot, then boots the very same 3D
 * module the editor uses. Everything interactive except "look around" is off:
 * no dock, no face swap, no action picker, one fixed action per snapshot.
 */

const params = new URLSearchParams(location.search);
const id = (params.get('id') || '').trim();

const stage = document.getElementById('stage');
const ownerName = document.getElementById('ownerName');
const badge = document.getElementById('viewBadge');
const authorLink = document.getElementById('authorLink');
const authorName = document.getElementById('authorName');
const makeOne = document.getElementById('makeOne');
const errBox = document.getElementById('viewError');
const errTitle = document.getElementById('errTitle');
const errText = document.getElementById('errText');
const loader = document.getElementById('mainTreeLoader');

const CFG = window.TREE_ME_CONFIG || {};
const API = (CFG.shareApi || '').replace(/\/+$/, '');

const THEME_PHOTO = {
  night: './assets/backgrounds/night.jpg',
  room: './assets/backgrounds/room.jpg',
  paper: '',
};

function fail(title, text) {
  errTitle.textContent = title;
  errText.textContent = text;
  errBox.hidden = false;
  if (loader) loader.hidden = true;
}

function applyTheme(theme) {
  const t = ['night', 'room', 'paper'].includes(theme) ? theme : 'night';
  stage.className = `stage theme-${t}`;
  const photo = THEME_PHOTO[t];
  if (photo) {
    stage.style.setProperty('--stage-photo', `url("${new URL(photo, location.href).href}")`);
    stage.classList.add('has-photo-bg');
  } else {
    stage.style.removeProperty('--stage-photo');
    stage.classList.remove('has-photo-bg');
  }
}

function showAuthor(snap) {
  const a = { ...(CFG.author || {}), ...((snap && snap.author) || {}) };

  // 左上角：作者头像
  const avatar = document.getElementById('viewAvatar');
  if (avatar) {
    const src = a.avatar || '';
    if (src) { avatar.src = src; avatar.hidden = false; }
    else avatar.hidden = true;
  }

  // 头像旁的「为作者打赏」
  const tip = document.getElementById('viewTip');
  if (tip) {
    if (a.tip) {
      tip.href = a.tip;
      tip.target = '_blank';
      tip.rel = 'noopener noreferrer';
      tip.hidden = false;
    } else {
      tip.hidden = false;
      tip.href = '#';
      tip.addEventListener('click', (e) => {
        e.preventDefault();
        tip.textContent = '打赏码还在准备，先谢谢你';
        setTimeout(() => { tip.textContent = '为作者打赏'; }, 2200);
      });
    }
  }

  // 右上角 GitHub
  const gh = document.getElementById('viewGithub');
  if (gh && a.github) {
    gh.href = a.github;
    gh.hidden = false;
  }
  ownerName.textContent = `${snap.name || 'MY TREE'}`;

  const blessEl = document.getElementById('viewBlessing');
  if (blessEl) {
    const text = (snap.blessing || '').trim();
    blessEl.textContent = text ? `「${text}」` : '';
    blessEl.hidden = !text;
  }
}

async function main() {
  if (!id) return fail('链接不完整', '地址里没有树的编号。');

  let snap;
  try {
    const base = API || '';
    const res = await fetch(`${base}/api/trees/${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (res.status === 404) return fail('这棵树不在了', '链接可能过期了，或者复制时少了几位。');
    if (!res.ok) return fail('树暂时打不开', '服务器打了个喷嚏，过一会儿再试试。');
    snap = await res.json();
  } catch (_) {
    return fail('连不上服务器', '检查一下网络，或者稍后再来。');
  }

  // 首屏文案 + 主题
  showAuthor(snap);
  applyTheme(snap.theme);
  document.title = `${snap.name || 'MY TREE'} · TREE ME`;

  // 访问来源用于"我也要种一棵"的回跳
  makeOne.href = `./${id ? `?from=${encodeURIComponent(id)}` : ''}`;

  // 3D 模块读取这些全局量来决定首帧的姿势/表情/光照
  window.__treeTheme = snap.theme || 'night';
  window.__treeAction = snap.action || 'greeting';
  window.__treeFaceData = snap.face || '';
  window.__treeReadonly = true;
  // 基础模型里已经带 idle/boxers/gorilla/facepalm/armflex；
  // 只有 Greeting / CanCan / SillyDance 才需要额外那 773KB
  const BASE_CLIPS = new Set(['idle', 'boxers', 'gorilla', 'facepalm', 'armflex']);
  window.__TREE_SKIP_EXTRA = BASE_CLIPS.has(snap.action || 'idle');
  // 分享页底部有一条操作栏，取景时按它的高度留白，构图与编辑器一致
  window.__TREE_VIEW_DOCK = 150;

  // 动态 import：保证全局量在模块初始化前就绪
  await import('./tree3d-main.js?v=150');

  const api = window.tree3dOrnaments;
  for (let i = 0; i < 200 && !(api && api.ready); i++) {
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!api || !api.ready) return fail('模型没加载出来', '刷新一次试试，或者回上一页。');

  // 按快照还原挂饰：并发拉取，否则 6 件挂饰会串行下载 6 次
  const list = snap.ornaments || [];
  await Promise.all(list.map((o) => api.add(o.id, { uid: o.uid, anchor: o.anchor }).catch(() => null)));

  // 固定动作 + 固定表情
  const main3d = window.tree3dMain;
  if (main3d) {
    if (typeof main3d.playAction === 'function') main3d.playAction(snap.action || 'greeting', true);
    if (typeof main3d.applyFace === 'function') main3d.applyFace(snap.face || '');
    if (typeof main3d.applyThemeLighting === 'function') main3d.applyThemeLighting(snap.theme || 'night');
  }

  const ACTION_LABEL = {
    idle: '待机', boxers: '拳击舞', gorilla: '猩猩', facepalm: '扶额', armflex: '秀肌',
    cancan: '康康舞', sillydance: '傻舞', greeting: '打招呼',
  };
  const actEl = document.getElementById('viewAction');
  if (actEl) {
    const label = ACTION_LABEL[snap.action];
    const ornCount = (snap.ornaments || []).length;
    const parts = [];
    if (label) parts.push(`动作 · ${label}`);
    parts.push(ornCount ? `挂饰 ${ornCount} 件` : '没有挂饰');
    actEl.textContent = parts.join('   ·   ');
    actEl.hidden = false;
  }

  // 复刻创建者的视角：否则挂饰可能全在背面，看起来「挂饰没了」
  if (snap.view && main3d && typeof main3d.setView === 'function') {
    main3d.setView(snap.view);
  }

  if (badge) badge.textContent = '只读 · 拖动可以转';   // badge 现在可能不存在，下面有 null 判断
  if (loader) loader.classList.add('is-hidden');

  // 首帧时 flex 布局可能还没稳定，取景会偏大/偏小；布局稳定后再取一次景
  const refit = () => { try { main3d.resetView(); } catch (_) {} };
  setTimeout(refit, 120);
  setTimeout(refit, 600);
  window.addEventListener('resize', () => setTimeout(refit, 60));

  // 朋友扫码进来常以为是循环视频，给一句 3.5 秒的拖动提示
  const hintEl = document.getElementById('viewHint');
  if (hintEl) {
    hintEl.hidden = false;
    requestAnimationFrame(() => hintEl.classList.add('is-in'));
    const hideHint = () => {
      hintEl.classList.remove('is-in');
      setTimeout(() => { hintEl.hidden = true; }, 400);
      window.removeEventListener('pointerdown', hideHint);
    };
    setTimeout(hideHint, 3500);
    window.addEventListener('pointerdown', hideHint, { passive: true });
  }

  startSnow();
}

/* ---------------------------------------------------------------- snow */
function startSnow() {
  const canvas = document.getElementById('snowCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = 0; let h = 0; let flakes = [];
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((w * h) / 26000);
    flakes = Array.from({ length: Math.min(90, Math.max(24, n)) }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      r: 0.8 + Math.random() * 1.8,
      vy: 12 + Math.random() * 26,
      vx: -8 + Math.random() * 16,
      a: 0.25 + Math.random() * 0.5,
      p: Math.random() * Math.PI * 2,
    }));
  }

  let last = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.p += dt * 1.4;
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(f.p) * 8) * dt;
      if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
      if (f.x < -4) f.x = w + 4; else if (f.x > w + 4) f.x = -4;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, 246, 232, ${f.a})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }

  resize();
  window.addEventListener('resize', resize);
  if (!reduce) requestAnimationFrame(tick);
}

main().catch((e) => {
  console.error(e);
  fail('这棵树打不开', '刷新一次试试。');
});
