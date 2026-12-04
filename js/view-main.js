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
  galaxy: './assets/backgrounds/galaxy.jpg',
  paper: '',
};

function fail(title, text) {
  errTitle.textContent = title;
  errText.textContent = text;
  errBox.hidden = false;
  if (loader) loader.hidden = true;
}

function applyTheme(theme) {
  const t = ['night', 'room', 'paper', 'galaxy'].includes(theme) ? theme : 'night';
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
  const a = { ...(CFG.author || {}) };   // 站长名片以站点配置为准，不被快照覆盖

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
  // 左上角是站长/作者名（不是树名）；树名单独显示在树的正上方
  const authorCfg = (window.TREE_ME_CONFIG && window.TREE_ME_CONFIG.author) || {};
  ownerName.textContent = authorCfg.name || 'TREE ME';
  const treeTitle = document.getElementById('viewTreeName');
  if (treeTitle) {
    const nm = String(snap.name || '').trim();
    if (nm) {
      treeTitle.textContent = nm;
      treeTitle.hidden = false;
    }
  }

}

async function main() {
  if (!id) return fail('链接不完整', '地址里没有树的编号。');

  let snap;
  try {
    const base = API || '';
    const res = await fetch(`${base}/api/trees/${encodeURIComponent(id)}`, {
    cache: 'no-store',
    // 弱网下别无限转圈：12 秒还没回来就当失败
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
  });
    if (res.status === 404) return fail('这棵树不在了', '链接可能过期了，或者复制时少了几位。');
    if (!res.ok) return fail('树暂时打不开', '刚才没连上，刷新试试');
    snap = await res.json();
  } catch (_) {
    return fail('连不上服务器', '检查一下网络，或者稍后再来。');
  }

  // 首屏文案 + 主题
  showAuthor(snap);
  applyTheme(snap.theme);
  document.title = `${snap.name || 'MY TREE'} - BE TREE MY FRIEND`;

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
  try {
  await import('./tree3d-main.js?v=181');
} catch (_) {
  return fail('模型没加载出来', '检查一下网络，刷新试试。');
}

  const api = window.tree3dOrnaments;
  for (let i = 0; i < 200 && !(api && api.ready); i++) {
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!api || !api.ready) return fail('模型没加载出来', '刷新一次试试，或者回上一页。');

  // 等 tree3d:ready（SDF + 锚点池就绪）再挂饰：
  // 否则在慢网下 boneMap 可能还没填，add() 会静默失败；第一帧也容易穿模。
  await new Promise((resolve) => {
    if (window.__tree3dReady) return resolve();
    let done = false;
    const finish = () => { if (done) return; done = true; window.__tree3dReady = true; resolve(); };
    window.addEventListener('tree3d:ready', finish, { once: true });
    setTimeout(finish, 9000);   // 兜底：别把页面卡死
  });

  // 按快照还原挂饰：并发拉取，否则 6 件挂饰会串行下载 6 次
  const list = snap.ornaments || [];
  const restored = await Promise.all(list.map((o) => api.add(o.id, { uid: o.uid, anchor: o.anchor }).catch(() => null)));
  window.__restoredOrn = restored.filter(Boolean).length;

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
    // 说人话，而且「跳」只配给真的在跳舞的动作：
    // 扶额、秀肌肉、学猩猩这种说「正在跳扶额」会很怪。
    const PHRASE = {
      idle: '待机中',
      boxers: '正在跳拳击舞',
      cancan: '正在跳康康舞',
      sillydance: '正在跳傻舞',
      greeting: '正在打招呼',
      gorilla: '在学猩猩',
      armflex: '在秀肌肉',
      facepalm: '在扶额',
    };
    const verb = PHRASE[snap.action] || (label ? `正在${label}` : '');
    let line = verb || '';
    if (ornCount) line += line ? `，挂了 ${ornCount} 件` : `挂了 ${ornCount} 件挂饰`;
    actEl.textContent = line;
    actEl.hidden = false;
  }

  // 复刻创建者的视角：否则挂饰可能全在背面，看起来「挂饰没了」
  if (snap.view && main3d && typeof main3d.setView === 'function') {
    main3d.setView(snap.view);
  }

  if (loader) loader.classList.add('is-hidden');

  // 首帧时 flex 布局可能还没稳定，取景会偏大/偏小；布局稳定后再取一次景
  // 只有「没有快照视角」时才回默认取景；有视角就严格按作者的来，不再复位
  const hasView = snap.view && Number.isFinite(snap.view.azimuth);
  if (!hasView) {
    try { main3d.resetView(); } catch (_) {}
    setTimeout(() => { try { main3d.resetView(); } catch (_) {} }, 600);
  }
  window.addEventListener('resize', () => {
    if (hasView) return;          // 有视角的不动，避免把作者构图冲掉
    setTimeout(() => { try { main3d.resetView(); } catch (_) {} }, 60);
  });

  // ---- 底部那张可拖动的贺卡 -------------------------------------------
  function setupGiftCard(blessing) {
    const card = document.getElementById('giftCard');
    const text = document.getElementById('giftText');
    if (!card) return;
    const bless = String(blessing || '').trim().slice(0, 50);
    if (!bless) return;
    if (text) text.textContent = bless;
    card.hidden = false;
    card.classList.add('is-entering');
    // 入场动画结束后必须摘掉 is-entering：否则 is-hint 移除时动画名切回 gift-in，
    // 会重新从 opacity:0 播一遍，看起来像卡片突然变半透明。
    setTimeout(() => card.classList.remove('is-entering'), 700);
    // 4 秒后给一个「按住可以拖动」的提示 + 轻微上浮动画
    setTimeout(() => {
      if (!card.hidden && !dragging && !card.classList.contains('is-entering')) {
        card.classList.add('is-hint');
      }
    }, 1400);
    setTimeout(() => card.classList.remove('is-hint'), 6200);

    // 位置与速度，纯 transform，pointer + 惯性 + 边界回弹
    let x = 0, y = 0, vx = 0, vy = 0;
    let dragging = false;
    let lastX = 0, lastY = 0, lastT = 0;
    let raf = 0;
    const baseRotate = -4;

    const bounds = () => {
      const stage = document.querySelector('.stage') || document.body;
      const r = stage.getBoundingClientRect();
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const cx = r.width / 2 - w / 2;
      return { minX: -cx + 6, maxX: cx - 6, minY: -r.height * 0.6, maxY: r.height * 0.45 - h * 0.2 };
    };

    const apply = (rot) => {
      card.style.transform = `translate(calc(-50% + ${x.toFixed(1)}px), ${y.toFixed(1)}px) rotate(${rot}deg)`;
    };

    const tick = () => {
      raf = 0;
      if (dragging) return;
      vx *= 0.92;
      vy *= 0.92;
      x += vx;
      y += vy;
      const b = bounds();
      // 越界回弹
      if (x < b.minX) { x = b.minX; vx = Math.abs(vx) * 0.42; }
      if (x > b.maxX) { x = b.maxX; vx = -Math.abs(vx) * 0.42; }
      if (y < b.minY) { y = b.minY; vy = Math.abs(vy) * 0.42; }
      if (y > b.maxY) { y = b.maxY; vy = -Math.abs(vy) * 0.42; }
      // 甩得越快，倾斜越明显
      const tilt = baseRotate + Math.max(-7, Math.min(7, vx * 0.9));
      apply(tilt);
      if (Math.abs(vx) > 0.12 || Math.abs(vy) > 0.12) raf = requestAnimationFrame(tick);
      else { apply(baseRotate); }
    };

    card.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      dragging = true;
      card.classList.remove('is-hint');
      card.classList.add('is-grabbing');
      card.setPointerCapture?.(e.pointerId);
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = performance.now();
      vx = 0; vy = 0;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      e.preventDefault();
    });

    card.addEventListener('pointermove', (e) => {
      if (!dragging || !e.isPrimary) return;
      const now = performance.now();
      const dt = Math.max(8, now - lastT);
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      x += dx;
      y += dy;
      vx = (dx / dt) * 16;
      vy = (dy / dt) * 16;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = now;
      apply(baseRotate + Math.max(-7, Math.min(7, vx * 0.9)));
    }, { passive: true });

    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      card.classList.remove('is-grabbing');
      try { card.releasePointerCapture?.(e.pointerId); } catch (_) {}
      if (!raf) raf = requestAnimationFrame(tick);
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
    card.addEventListener('pointerleave', end);
  }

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
    setTimeout(hideHint, 5200);
    window.addEventListener('pointerdown', hideHint, { passive: true });
  }

  setupGiftCard(snap && snap.blessing);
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
