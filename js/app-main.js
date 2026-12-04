(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
  const rand = (a, b) => a + Math.random() * (b - a);
  const cleanPublicText = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const looksLikeLink = (v) => /(https?:\/\/|www\.|\.com\b|@[a-z0-9_]{2,})/i.test(String(v || ''));

  const STORAGE_KEY = 'tree-me-v2';
  const params = new URLSearchParams(location.search);
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const THEMES = {
    night: { name: '雪夜', sub: 'MIDNIGHT', bg: './assets/backgrounds/night.jpg' },
    room: { name: '暖屋', sub: 'HEARTH', bg: './assets/backgrounds/room.jpg' },
    paper: { name: '画册', sub: 'STUDIO', bg: null },
    galaxy: { name: '银河战舰', sub: 'GALAXY', bg: './assets/backgrounds/galaxy.jpg' },
    custom: { name: '自定义', sub: 'YOURS', bg: null },
  };
  const ACTIONS = {
    idle: { name: '待机', glyph: '◡' },
    boxers: { name: '拳击舞', glyph: '✦' },
    gorilla: { name: '猩猩', glyph: '⊙' },
    facepalm: { name: '扶额', glyph: '…' },
    armflex: { name: '秀肌', glyph: '✚' },
    cancan: { name: '康康舞', glyph: '♞' },
    sillydance: { name: '傻舞', glyph: '✧' },
    greeting: { name: '打招呼', glyph: '☺' },
  };

  const DEFAULTS = {
    version: 1,
    treeName: 'MY TREE',
    faceData: '',
    theme: 'night',
    action: 'greeting',
    sound: true,
    bgm: false,
    ornaments: [],
    blessing: '',
    eggUnlocked: false,
    galaxyUnlocked: false,
  };

  function loadState() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) {}
    const s = Object.assign({}, DEFAULTS, saved && typeof saved === 'object' ? saved : {});
    s.theme = THEMES[s.theme] ? s.theme : 'night';
    s.galaxyUnlocked = s.galaxyUnlocked === true;
    if (s.theme === 'galaxy' && !s.galaxyUnlocked) s.theme = 'night';
    if (s.theme === 'custom' && !s.customBg) s.theme = 'night';
    s.action = ACTIONS[s.action] ? s.action : 'greeting';
    s.treeName = String(s.treeName || 'MY TREE').slice(0, 10);
    s.faceData = typeof s.faceData === 'string' && s.faceData.startsWith('data:image/') ? s.faceData : '';
    s.sound = s.sound !== false;
    s.bgm = s.bgm === true;
    s.eggUnlocked = s.eggUnlocked === true;
    s.customBg = typeof s.customBg === 'string' && s.customBg.startsWith('data:image/') ? s.customBg : '';
    s.ornaments = Array.isArray(s.ornaments)
      ? s.ornaments.filter((o) => o && ORNAMENT_BY_ID[o.id] && o.anchor
        && typeof o.anchor.bone === 'string'
        && Array.isArray(o.anchor.local) && o.anchor.local.length === 3
        && o.anchor.local.every((v) => Number.isFinite(v)))
        .slice(0, ORNAMENT_MAX)
      : [];
    return s;
  }

  let state = loadState();
  let toastTimer = 0;
  let currentTab = 'ornaments';
  let pendingAddCount = 0;
  let hintFaded = false;

  const app = $('#app');
  const stage = $('#stage');
  const themePanel = $('#themePanel');
  const actionPanel = $('#actionPanel');
  const ornamentPanel = $('#ornamentPanel');
  const ornamentTools = $('#ornamentTools');
  const treeNameText = $('#treeNameText');
  const stageHint = $('#stageHint');
  const dragGhost = $('#dragGhost');
  const dragGhostImg = $('#dragGhostImg');
  const dragGhostLabel = $('#dragGhostLabel');
  const toast = $('#toast');
  const toastIcon = $('#toastIcon');
  const toastText = $('#toastText');
  const sparkLayer = $('#sparkLayer');
  const faceModal = $('#faceModal');
  const faceFile = $('#faceFile');
  const cropCanvas = $('#cropCanvas');
  const cropBox = $('#cropBox');
  const faceZoom = $('#faceZoom');
  const faceUseBtn = $('#faceUseBtn');
  const fxPreview = $('#fxPreview');
  const fxEyes = $('#fxEyes');
  const fxNose = $('#fxNose');
  const fxLips = $('#fxLips');
  const fxEyesStrength = $('#fxEyesStrength');
  const fxNoseStrength = $('#fxNoseStrength');
  const fxLipsStrength = $('#fxLipsStrength');
  const identityModal = $('#identityModal');
  const nameInput = $('#nameInput');
  const infoModal = $('#infoModal');
  const soundBtn = $('#soundBtn');
  const cardModal = document.getElementById('cardModal');
  const modals = [faceModal, identityModal, infoModal, cardModal];
  let cardShot = null;
  let cardPhoto = '';   // 用户看到的那一张原图，分享时复用
  const tipState = { moved: false, cardHinted: false };
  // 彩蛋：寄语里有 12138 再点「i」才解锁朋友头像那一组
  let cardPhotoAction = '';   // 这张照片是在哪个动作下拍的
  let cardHasQR = false;      // 当前预览图有没有二维码
  let blessTimer = 0;

  // 按当前阶段切换贺卡按钮：未生成 → 生成；已生成 → 保存 / 复制
  function applyCardStage() {
    const shareBtn = $('#cardShare');
    const dlBtn = $('#cardDownload');
    const hint = $('#cardSaveHint');
    const dupCopy = $('#shareCopy');
    const mainRow = document.querySelector('.card-actions-main');
    if (dupCopy) dupCopy.hidden = cardHasQR;   // 避免两个「复制」按钮
    if (shareBtn) shareBtn.textContent = cardHasQR ? '保存分享图' : '生成二维码贺卡';
    if (dlBtn) dlBtn.textContent = cardHasQR ? '复制分享链接' : '只保存无二维码静图';
    if (mainRow) mainRow.classList.toggle('is-generated', cardHasQR);
    if (hint) hint.hidden = !cardHasQR;
  }

  // 只有换了动作之后，才需要「把照片也换成这个姿势」
  function syncCardSpec() {
    const el = document.getElementById('cardSpec');
    if (!el) return;
    const photoName = ACTIONS[cardPhotoAction] ? ACTIONS[cardPhotoAction].name : '—';
    const shareName = ACTIONS[state.action] ? ACTIONS[state.action].name : '—';
    el.textContent = photoName === shareName
      ? `照片和扫码都是「${photoName}」`
      : `照片是「${photoName}」，扫码会跳「${shareName}」`;
    el.classList.toggle('is-mismatch', photoName !== shareName);
  }

  function syncReshootBtn() {
    const btn = $('#cardReshoot');
    if (!btn) return;
    const changed = state.action !== cardPhotoAction;
    btn.hidden = !changed;
    if (changed) btn.textContent = `把照片也换成「${ACTIONS[state.action].name}」姿势`;
    syncCardSpec();
  }

  const sound = new SoundEngine();
  const faceSession = {
    img: null, zoom: 1, x: 0, y: 0, dragging: false, startX: 0, startY: 0, originX: 0, originY: 0,
    fx: { eyes: false, eyeStrength: 0.6, nose: false, noseStrength: 0.42, lips: false, lipStrength: 0.58 },
  };
  let fxPreviewRaf = 0;

  // -----------------------------------------------------------------
  // persistence / utilities
  // -----------------------------------------------------------------

  function saveState() {
    const payload = {
      version: DEFAULTS.version,
      treeName: state.treeName,
      faceData: state.faceData,
      theme: state.theme,
      action: state.action,
      sound: state.sound,
      bgm: state.bgm,
      blessing: state.blessing || '',
      eggUnlocked: state.eggUnlocked === true,
      galaxyUnlocked: state.galaxyUnlocked === true,
      customBg: state.customBg || '',
      ornaments: state.ornaments.map((o) => ({ uid: o.uid, id: o.id, anchor: o.anchor })),
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch (_) {}
  }

  function primeAudio() {
    sound.init();
    sound.setEnabled(state.sound);
    // 首次手势后才能起 BGM（浏览器自动播放策略）
    if (state.bgm && state.sound && sound.ready) sound.startBgm();
  }

  function vibrate(ms = 8) {
    if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (_) {} }
  }

  function fadeHintOnce() {
    if (hintFaded || !stageHint) return;
    hintFaded = true;
    stageHint.classList.add('is-faded');
  }

  function showToast(message, icon = '✦') {
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toastIcon.textContent = icon;
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2100);
  }

  function sparkleAt(x, y, count = 9) {
    if (prefersReduced) return;
    const colors = ['#F4D99F', '#FFF3CC', '#E9BD6F', '#F2A69A'];
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'spark';
      const angle = rand(0, Math.PI * 2);
      const dist = rand(22, 68);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.color = colors[i % colors.length];
      el.style.fontSize = `${rand(8, 14)}px`;
      el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      el.style.setProperty('--dy', `${Math.sin(angle) * dist + rand(-10, 18)}px`);
      el.style.setProperty('--dr', `${rand(-180, 180)}deg`);
      sparkLayer.appendChild(el);
      setTimeout(() => el.remove(), 1100);
    }
  }

  function refreshInert() {
    const blocked = modals.some((m) => !m.hidden);
    app.inert = blocked;
    app.style.pointerEvents = blocked ? 'none' : '';
  }

  const INTRO_KEY = 'tree-me-intro-seen-v1';

  // 第一次进站先讲清楚怎么玩：等树装好、首屏稳定后再弹，避免和加载动画抢注意力
  // 手机 / 桌面用不同操作说明（原来写死桌面版，手机用户看不懂）
  function applyInputHintText() {
    const coarse = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const foot = document.getElementById('introFootHint');
    if (foot) {
      foot.textContent = coarse
        ? '单指转树，双指缩放，双击复位'
        : '拖动转树，滚轮缩放，双击复位';
    }
  }

  function markIntroSeen() {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch (_) {}
  }

  function maybeShowIntro() {
    let seen = false;
    try { seen = Boolean(localStorage.getItem(INTRO_KEY)); } catch (_) {}
    if (seen || !infoModal) return;
    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      if (!infoModal.hidden) return;
      openModal(infoModal);
    };
    // 等树真的装好再弹：否则会盖住加载界面，用户还没看见树就要做决定
    window.addEventListener('tree3d:ready', show, { once: true });
    setTimeout(show, 6000);   // 兜底：万一模型慢，也不要永远不弹
  }

  function openModal(el) {
    el.hidden = false;
    refreshInert();
    primeAudio();
    sound.click();
  }

  function closeModal(el) {
    el.hidden = true;
    refreshInert();
    // 首次引导只出现一次：看到即记，之后从右上角「说明」还能再打开
    if (el && el.id === 'infoModal') {
      try { localStorage.setItem(INTRO_KEY, '1'); } catch (_) {}
    }
  }

  // -----------------------------------------------------------------
  // 3D stage bridge
  // -----------------------------------------------------------------

  function renderTreeName() {
    if (treeNameText) treeNameText.textContent = state.treeName || 'MY TREE';
  }

  function renderFace() {
    // 左上角品牌标记：换过脸就显示用户的脸
    const mark = document.querySelector('.brand-mark');
    const faceImg = document.getElementById('brandFace');
    if (mark && faceImg) {
      const has = Boolean(state.faceData);
      mark.classList.toggle('is-face', has);
      faceImg.hidden = !has;
      if (has) faceImg.src = state.faceData;
    }

    window.__treeFaceData = state.faceData || '';
    window.dispatchEvent(new CustomEvent('tree:face', { detail: { dataUrl: state.faceData || '' } }));
  }

  function applyTheme() {
    stage.className = `stage theme-${state.theme}`;
    // 背景图：内置主题用 assets/backgrounds 里的图，自定义主题用用户上传的 dataURL
    const url = state.theme === 'custom'
      ? (state.customBg || '')
      : (THEMES[state.theme] && THEMES[state.theme].bg) || '';
    if (url) {
      // 注意：CSS 变量里的 url() 会按"消费它的样式表目录"解析，
      // 直接放 './assets/...' 会变成 /css/assets/... 404，所以这里转绝对地址。
      const abs = url.startsWith('data:') ? url : new URL(url, location.href).href;
      stage.style.setProperty('--stage-photo', `url("${abs}")`);
      stage.classList.add('has-photo-bg');
    } else {
      stage.style.removeProperty('--stage-photo');
      stage.classList.remove('has-photo-bg');
    }
    window.__treeTheme = state.theme;
    window.dispatchEvent(new CustomEvent('tree:theme', { detail: { theme: state.theme } }));
    $$('.theme-card').forEach((el) => el.classList.toggle('is-active', el.dataset.themeCard === state.theme));
  }

  function applyAction() {
    $$('.action-card').forEach((el) => el.classList.toggle('is-active', el.dataset.action === state.action));
    window.__treeAction = state.action;
    window.dispatchEvent(new CustomEvent('tree:action', { detail: { action: state.action } }));
  }

  function setTheme(theme) {
    if (!THEMES[theme]) return;
    // 选了"自定义"但还没有图，就退回雪夜，避免出现空背景
    if (theme === 'custom' && !state.customBg) {
      showToast('先上传一张背景图吧', '!');
      return;
    }
    state.theme = theme;
    saveState();
    applyTheme();
  }

  function setAction(action) {
    if (!ACTIONS[action]) return;
    state.action = action;
    saveState();
    applyAction();
  }
  window.treeMeSetAction = setAction;

  // -----------------------------------------------------------------
  // dock tabs & panels
  // -----------------------------------------------------------------

  function setTab(tab) {
    if (tab !== 'themes' && tab !== 'actions' && tab !== 'ornaments' && tab !== 'galaxy') return;
    currentTab = tab;
    $$('.dock-tab').forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    $$('.dock-panel').forEach((p) => {
      const active = p.dataset.panel === tab;
      p.classList.toggle('is-active', active);
      p.hidden = !active;
    });
    if (ornamentTools) {
      ornamentTools.classList.toggle('is-hidden', tab !== 'ornaments');
    }
  }

  // 背景右边那个「银河」按钮：解锁后才出现
  function renderGalaxyPanel() {
    const tabBtn = document.getElementById('galaxyTab');
    const panel = document.getElementById('galaxyPanel');
    if (!tabBtn || !panel) return;
    tabBtn.hidden = !state.galaxyUnlocked;
    if (!state.galaxyUnlocked) {
      if (currentTab === 'galaxy') setTab('themes');
      panel.innerHTML = '';
      return;
    }
    const cards = ORNAMENT_EGG.map((o) => `
      <button class="ornament-card galaxy-card" type="button" data-ornament="${o.id}" aria-label="登舰：${o.name}">
        <img src="./assets/ornaments/thumbs/${o.id}.webp" alt="" draggable="false" />
        <span class="ornament-name">${o.name}</span>
      </button>`).join('');
    panel.innerHTML = `<div class="ornament-track">${cards}</div>`;
  }

  function renderThemePanel() {
    const builtins = Object.entries(THEMES)
      .filter(([id]) => id !== 'custom')
      .filter(([id]) => id !== 'galaxy' || state.galaxyUnlocked)
      .map(([id, t]) => {
        const absBg = t.bg ? new URL(t.bg, location.href).href : '';
        return `
      <button class="theme-card${absBg ? ' has-theme-photo' : ''}" type="button" data-theme-card="${id}" aria-label="氛围：${t.name}"
        ${absBg ? `style="--card-bg:url('${absBg}')"` : ''}>
        <span class="theme-preview"></span>
        <span class="theme-name">${t.name}</span>
      </button>`;
      }).join('');

    const customTile = state.customBg
      ? `<button class="theme-card has-theme-photo${state.theme === 'custom' ? ' is-active' : ''}" type="button" data-theme-card="custom"
           aria-label="氛围：我的背景" style="--card-bg:url('${state.customBg}')">
           <span class="theme-preview"></span>
           <span class="theme-name">我的背景</span>
         </button>`
      : '';

    const crew = '';

    themePanel.innerHTML = `<div class="theme-track">${builtins}${customTile}
      <button class="theme-card theme-upload" type="button" id="bgUploadBtn" aria-label="上传背景图">
        <span class="theme-upload-plus">＋</span>
        <span class="theme-name">上传背景</span>
      </button></div>
      ${crew}
      ${state.customBg ? '<div class="theme-actions"><button class="mini-btn" type="button" id="bgClearBtn">移除我的背景</button></div>' : ''}
      <input type="file" id="bgFileInput" accept="image/*" hidden />`;
    applyTheme();

    renderGalaxyPanel();
    const upBtn = $('#bgUploadBtn');
    const fileInput = $('#bgFileInput');
    if (upBtn && fileInput) {
      upBtn.addEventListener('click', () => { primeAudio(); sound.click(); fileInput.click(); });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0];
        if (file) handleBgUpload(file);
        fileInput.value = '';
      });
    }
    const clearBtn = $('#bgClearBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.customBg = '';
        if (state.theme === 'custom') state.theme = 'night';
        saveState();
        renderThemePanel();
        showToast('已移除自定义背景', '✦');
      });
    }
  }

  /** 把手动选的图片压到 1600 宽、JPEG 0.82 再存，避免撑爆 localStorage */
  function handleBgUpload(file) {
    if (!file.type.startsWith('image/')) { showToast('请选图片文件', '!'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const MAX_W = 1600;
        const scale = Math.min(1, MAX_W / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        let q = 0.82;
        let url = c.toDataURL('image/jpeg', q);
        // 仍然过大就再降质量（localStorage 一般 5MB）
        while (url.length > 2.6 * 1024 * 1024 && q > 0.45) {
          q -= 0.12;
          url = c.toDataURL('image/jpeg', q);
        }
        state.customBg = url;
        state.theme = 'custom';
        try {
          saveState();
        } catch (_) {
          showToast('这张图太大了，浏览器存不下', '!');
        }
        renderThemePanel();
        sound.sparkle();
        showToast('背景已换好（仅本地贺卡生效，扫码页显示雪夜）', '✦');
      };
      img.onerror = () => showToast('这张图读不出来，换一张试试', '!');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function renderActionPanel() {
    actionPanel.innerHTML = `<div class="action-track">${Object.entries(ACTIONS).map(([id, a]) => `
      <button class="action-card" type="button" data-action="${id}" aria-label="动作：${a.name}">
        <span class="action-glyph">${a.glyph}</span>
        <span>${a.name}</span>
      </button>`).join('')}</div>`;
    applyAction();
  }

  // -----------------------------------------------------------------
  // 3D ornaments + drag-to-place + 3D icon hydration
  // -----------------------------------------------------------------

  const ornApi = () => window.tree3dOrnaments || null;

  function updateOrnamentCount() {
    const el = $('#ornamentCount');
    if (!el) return;
    const n = state.ornaments.length;
    el.textContent = `${n}/${ORNAMENT_MAX}`;
    el.classList.toggle('is-full', n >= ORNAMENT_MAX);
  }

  function renderOrnamentPanel() {
    const list = state.eggUnlocked ? ORNAMENT_CATALOG : ORNAMENT_NORMAL;
    const cards = list.map((o) => `
      <button class="ornament-card" type="button" data-ornament="${o.id}" aria-label="挂上${o.name}">
        <img src="./assets/ornaments/thumbs/${o.id}.webp" alt="" draggable="false" />
        <span class="ornament-name">${o.name}</span>
      </button>`).join('');
    ornamentPanel.innerHTML = `<div class="ornament-track">${cards}</div>`;
    updateOrnamentCount();
  }

  let shelfDragActive = false;
  const dragActive = () => shelfDragActive || Boolean(window.__dragState && window.__dragState());

  // 开页不一次性烘焙 18 张（18 个 GLB + 18 次 toDataURL 会顶住主线程）。
  // 改成：只渲染「货架视口内」的卡片，其余等滚到附近再补，静态 webp 先顶着。
  async function hydrate3dIcons() {
    const api = ornApi();
    if (!api || !api.renderThumb) return;
    const track = ornamentPanel.querySelector('.ornament-track') || ornamentPanel;
    const queue = new Map();
    let running = false;
    let disposed = false;

    const hydrateOne = async (card) => {
      const id = card.dataset.ornament;
      if (!id || card.dataset.hydrated === '1') return;
      card.dataset.hydrated = '1';
      const url = await api.renderThumb(id);
      if (url) {
        const img = card.querySelector('img');
        if (img) img.src = url;
      }
    };

    const pump = async () => {
      if (running) return;
      running = true;
      while (queue.size) {
        const card = queue.keys().next().value;
        queue.delete(card);
        if (!card.isConnected) continue;
        await hydrateOne(card);
        // 让出一帧，避免连续 toDataURL 把主线程堵死
        await new Promise((r) => requestAnimationFrame(() => r()));
        if (dragActive()) { await new Promise((r) => setTimeout(r, 260)); }
      }
      running = false;
      if (!disposed && !queue.size) {
        disposed = true;
        if (api.disposeThumbs) api.disposeThumbs();
      }
    };

    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        queue.set(en.target, true);
        io.unobserve(en.target);
      }
      pump();
    }, { root: track, rootMargin: '240px' });

    ornamentPanel.querySelectorAll('.ornament-card').forEach((c) => {
      if (c.dataset.hydrated === '1') return;
      io.observe(c);
    });
  }

  async function addOrnament(id, dropPoint = null) {
    const api = ornApi();
    if (!ORNAMENT_BY_ID[id]) return;
    if (!api || !api.ready) { showToast('3D 树还在装配，稍等一下'); return; }
    if (state.ornaments.length + pendingAddCount >= ORNAMENT_MAX) {
      showToast('树上挂满了，先取下一件吧', '!');
      sound.error();
      return;
    }
    pendingAddCount++;
    let rec = null;
    try {
      rec = dropPoint ? await api.placeAt(id, dropPoint.x, dropPoint.y) : await api.add(id);
    } finally {
      pendingAddCount = Math.max(0, pendingAddCount - 1);
    }
    if (!rec) {
      showToast(dropPoint ? '拖到树上再松手哦。' : '这件挂饰没挂上，再试一次。', '!');
      sound.error();
      return;
    }
    fadeHintOnce();
    state.ornaments.push(rec);
    saveState();
    updateOrnamentCount();
    primeAudio();
    sound.ornament(id);   // 每件挂饰各自的音色
    vibrate(6);
    if (dropPoint) {
      sparkleAt(dropPoint.x, dropPoint.y, 9);
    } else {
      const canvas = $('#mainTree3d');
      if (canvas) {
        const r = canvas.getBoundingClientRect();
        sparkleAt(r.left + r.width * rand(0.42, 0.58), r.top + r.height * rand(0.34, 0.58), 7);
      }
    }
    if (state.ornaments.length === 1) {
      showToast('第一件挂上了，转一转树看它晃', '✦');
    } else if (state.ornaments.length === 2) {
      showToast('小技巧：按住树上的挂饰可以换位置，拖出树外就甩掉', '✦');
    } else {
      showToast(`「${ORNAMENT_BY_ID[id].name}」挂上去了`, '✦');
    }

    // 有脸 + 挂了 3 件：提示可以拍贺卡了（只提示一次）
    if (!tipState.cardHinted && (state.faceData || state.ornaments.length >= 1)) {
      tipState.cardHinted = true;
      const camBtn = document.getElementById('cardBtn');
      if (camBtn) {
        camBtn.classList.add('is-hinting');
        setTimeout(() => camBtn.classList.remove('is-hinting'), 6200);
      }
      setTimeout(() => showToast('差不多了，点右上角相机就能拍贺卡', '✦'), 900);
    }
  }

  function undoOrnament() {
    const api = ornApi();
    const last = state.ornaments[state.ornaments.length - 1];
    if (!api || !last) return;
    api.remove(last.uid);
    state.ornaments.pop();
    saveState();
    updateOrnamentCount();
    sound.click();
    showToast('已取下最后一件。');
  }

  let clearArmedAt = 0;

  function clearAllOrnaments() {
    const api = ornApi();
    if (!api || !state.ornaments.length) return;
    api.clear();
    state.ornaments = [];
    saveState();
    updateOrnamentCount();
    sound.click();
    showToast('树上已清空。');
  }

  function randomOrnament() {
    const ids = (state.eggUnlocked ? ORNAMENT_CATALOG : ORNAMENT_NORMAL).map((o) => o.id);
    addOrnament(ids[Math.floor(Math.random() * ids.length)]);
  }

  let restoreStarted = false;
  let restoring = false;
  async function restoreOrnaments() {
    const api = ornApi();
    if (!api || !api.ready) return;
    // 只允许恢复一次：init() 里既挂了 tree3d:ready 监听、又可能在已就绪时直接调用，
    // 两次并发恢复会拿同一个 uid 重建实例，tree3d 先移除旧实例并派发 removed，
    // 上层就会当成"用户取下挂饰"把存档写少一件。
    if (restoreStarted) return;
    restoreStarted = true;
    const saved = state.ornaments.slice();
    if (saved.length) {
      restoring = true;
      state.ornaments = [];
      // 并发复原：串行的话 6 件挂饰要等 6 次 GLB 往返
      const results = await Promise.all(saved.map(async (rec) => {
        let added = null;
        try {
          added = await api.add(rec.id, { uid: rec.uid, anchor: rec.anchor });
        } catch (err) {
          window.__restoreErr = String(err && err.message || err);
        }
        // 恢复失败先重试一次；仍失败就保留记录，绝不覆盖存档
        if (!added) {
          await new Promise((r) => setTimeout(r, 500));
          added = await api.add(rec.id, { uid: rec.uid, anchor: rec.anchor }).catch(() => null);
        }
        return added;
      }));
      const failed = [];
      results.forEach((added, i) => {
        if (added) state.ornaments.push(added);
        else failed.push(saved[i]);
      });
      if (failed.length) {
        console.warn('[restore] 未能还原', failed.map((f) => f.id).join(','), '已保留在存档里');
        state.ornaments.push(...failed);
      }
      // 这里不要再写存档：写下去就等于承认"恢复失败即删除"，
      // 网络抖动时一次失败会永久丢挂饰。原样保留，下次打开再试。
      updateOrnamentCount();
    }
    restoring = false;
    hydrate3dIcons();
  }

  // -----------------------------------------------------------------
  // shelf drag-to-place & tap-to-hang
  // -----------------------------------------------------------------

  function initOrnamentDrag() {
    let drag = null;
    let previewRaf = 0;
    let lastPreviewT = 0;
    // 拖影抬得更高，落点白点单独抬一档：手机上手指不会同时盖住两个
    // 唯一真源：白点（落点）与拖影在屏幕上的高度差。同步给 tree3d，
    // 这样「从货架拖」和「在树上重新挪位」是同一套手感。
    // 白点（落点）尽量贴近手指，拖影要抬得足够高，两者至少留 80px 空隙，
    // 否则 62px 的图标会盖住白点，用户看不清自己要放在哪。
    const DRAG_LIFT = { mouse: { preview: 0, ghost: 62 }, touch: { preview: 40, ghost: 132 } };
    const syncLift = () => {
      if (window.tree3dMain && window.tree3dMain.setDragLift) window.tree3dMain.setDragLift(DRAG_LIFT);
    };
    syncLift();
    // tree3d 可能还没加载完，首次按下时再同步一次
    window.addEventListener('pointerdown', syncLift, { passive: true, once: true });
    const getGhostLift = (e) => (e.pointerType === 'mouse' ? DRAG_LIFT.mouse.ghost : DRAG_LIFT.touch.ghost);
    const getPreviewLift = (e) => (e.pointerType === 'mouse' ? DRAG_LIFT.mouse.preview : DRAG_LIFT.touch.preview);

    const flushPreview = () => {
      previewRaf = 0;
      if (!drag || !drag.active || drag.cancelled) return;
      const now = performance.now();
      if (now - lastPreviewT < 90) {
        previewRaf = requestAnimationFrame(flushPreview);
        return;
      }
      if (drag.lastPickX != null && Math.abs(drag.lastX - drag.lastPickX) + Math.abs(drag.lastY - drag.lastPickY) < 2) {
        previewRaf = requestAnimationFrame(flushPreview);
        return;
      }
      lastPreviewT = now;
      drag.lastPickX = drag.lastX;
      drag.lastPickY = drag.lastY;
      const api = ornApi();
      const res = api && api.previewAt ? api.previewAt(drag.previewX, drag.previewY) : { hit: false };
      drag.overTree = Boolean(res.hit);
      dragGhost.classList.toggle('is-over-tree', drag.overTree);
    };

    const dockPanels = document.querySelector('.dock-panels') || ornamentPanel;
    dockPanels.addEventListener('pointerdown', (e) => {
      const card = e.target.closest('[data-ornament]');
      if (!card || !e.isPrimary) return;
      const img = card.querySelector('img');
      drag = {
        id: card.dataset.ornament,
        imgSrc: img ? img.src : '',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        cancelled: false,
        overTree: false,
        lastX: e.clientX,
        lastY: e.clientY - getPreviewLift(e),
      };
    }, { passive: true });

    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId || drag.cancelled) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;

      if (!drag.active) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          drag.cancelled = true;
          return;
        }
        if (dy < -10 && Math.abs(dy) >= Math.abs(dx) * 0.8) {
          drag.active = true;
          dragGhostImg.src = drag.imgSrc;
          dragGhost.hidden = false;
          shelfDragActive = true;
          if (window.tree3dMain && window.tree3dMain.setSubsteps) window.tree3dMain.setSubsteps(2);
          primeAudio();
          vibrate(4);
        } else {
          return;
        }
      }

      e.preventDefault();
      const targetX = e.clientX;
      const targetY = e.clientY - getGhostLift(e);
      drag.previewX = e.clientX;
      drag.previewY = e.clientY - getPreviewLift(e);
      drag.lastX = targetX;
      drag.lastY = targetY;
      // 纯 GPU 位移，零布局回流，手机端拖动 60fps 丝滑无卡顿
      dragGhost.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%)`;

      if (!previewRaf) {
        previewRaf = requestAnimationFrame(flushPreview);
      }
    }, { passive: false });

    const finish = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const d = drag;
      drag = null;
      if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; }

      const api = ornApi();
      if (api && api.clearPreview) api.clearPreview();
      dragGhost.hidden = true;
      dragGhost.classList.remove('is-over-tree');
      shelfDragActive = false;
      if (window.tree3dMain && window.tree3dMain.setSubsteps) window.tree3dMain.setSubsteps(4);

      if (d.cancelled) return;

      if (d.active) {
        // 落点用"白点"的坐标（previewX/Y），不是拖影的坐标。
        // 拖影比白点高一大截，用拖影坐标会出现"白点在下面、挂到上面去"的错位感。
        const px = d.previewX != null ? d.previewX : d.lastX;
        const py = d.previewY != null ? d.previewY : d.lastY;
        addOrnament(d.id, { x: px, y: py });
      } else {
        const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
        if (dist < 10) {
          primeAudio();
          addOrnament(d.id);
        }
      }
    };

    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  // -----------------------------------------------------------------
  // identity
  // -----------------------------------------------------------------

  function openIdentity() {
    nameInput.value = state.treeName;
    openModal(identityModal);
  }

  function saveIdentity() {
    const name = cleanPublicText(nameInput.value, 10) || 'MY TREE';
    if (looksLikeLink(name)) { showToast('名字里不要放链接或联系方式。', '!'); sound.error(); return; }
    state.treeName = name;
    saveState();
    renderTreeName();
    closeModal(identityModal);
    sound.click();
    showToast(`这棵树叫「${name}」了。`);
  }

  // -----------------------------------------------------------------
  // face import
  // -----------------------------------------------------------------

  function centerFaceInCrop(zoom) {
    const img = faceSession.img;
    if (!img) { faceSession.x = 0; faceSession.y = 0; return; }
    const size = cropCanvas.width;
    const base = Math.max(size / img.width, size / img.height) * zoom;
    const displayedH = img.height * base;
    const top = (size - displayedH) / 2;
    const focusY = img.height * 0.30 * base;
    faceSession.x = 0;
    faceSession.y = size / 2 - (top + focusY);
  }

  function drawFaceCrop() {
    const ctx = cropCanvas.getContext('2d');
    const size = cropCanvas.width;
    ctx.clearRect(0, 0, size, size);
    if (!faceSession.img) {
      ctx.fillStyle = '#143327';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(244,235,215,.38)';
      ctx.font = '600 13px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('选择一张照片', size / 2, size / 2 + 5);
      requestFaceFxPreview();
      return;
    }
    const crop = makeCoverCropCanvas(faceSession.img, faceSession.zoom, faceSession.x, faceSession.y, size);
    ctx.drawImage(crop, 0, 0);
    requestFaceFxPreview();
  }

  function requestFaceFxPreview() {
    if (fxPreviewRaf) return;
    fxPreviewRaf = requestAnimationFrame(() => {
      fxPreviewRaf = 0;
      drawFaceFxPreview();
    });
  }

  function drawFaceFxPreview() {
    if (!fxPreview) return;
    const ctx = fxPreview.getContext('2d');
    const size = fxPreview.width;
    ctx.clearRect(0, 0, size, size);
    if (!faceSession.img) {
      ctx.fillStyle = '#143327';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(244,235,215,.34)';
      ctx.font = '600 11px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('等待照片', size / 2, size / 2 + 4);
      return;
    }
    const scale = size / cropCanvas.width;
    const crop = makeCoverCropCanvas(faceSession.img, faceSession.zoom, faceSession.x * scale, faceSession.y * scale, size);
    const filtered = funhouseFaceCanvas(crop, faceSession.fx);
    ctx.drawImage(filtered, 0, 0);
  }

  function syncFaceEmptyState() {
    const box = document.getElementById('cropBox');
    const controls = document.getElementById('faceControls');
    const empty = faceSession.img === null;
    if (box) box.classList.toggle('is-empty', empty);
    if (controls) controls.hidden = empty;
    const choose = document.getElementById('faceChooseBtn');
    if (choose) choose.textContent = empty ? '从相册选照片' : '重选照片';
    const reset = document.getElementById('faceResetBtn');
    if (reset) reset.hidden = !(state.faceData);
  }

  function openFace() {
    faceSession.img = null;
    faceSession.zoom = 1.55;
    faceSession.x = 0;
    faceSession.y = 0;
    faceZoom.value = '1.55';
    faceUseBtn.disabled = true;
    faceFile.value = '';
    drawFaceCrop();
    syncFaceEmptyState();
    openModal(faceModal);
  }

  function loadFaceFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { showToast('请选择图片文件。'); return; }
    if (file.size > 15 * 1024 * 1024) { showToast('照片太大了，请选 15MB 以内的图片。'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        faceSession.img = img;
        faceSession.zoom = 1.55;
        faceZoom.value = '1.55';
        centerFaceInCrop(faceSession.zoom);
        faceUseBtn.disabled = false;
        syncFaceEmptyState();
        drawFaceCrop();
      };
      img.onerror = () => showToast('这张图片读不出来，换一张试试。');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function useFace() {
    if (!faceSession.img) return;
    const scale = 512 / cropCanvas.width;
    const crop = makeCoverCropCanvas(faceSession.img, faceSession.zoom, faceSession.x * scale, faceSession.y * scale, 512);
    const spaced = funhouseFaceCanvas(crop, faceSession.fx);
    // 用 JPEG：512px 的 PNG 常到几百 KB，JPEG 只要几十 KB，服务端上限才放得下
    state.faceData = spaced.toDataURL('image/jpeg', 0.86);
    saveState();
    renderFace();
    closeModal(faceModal);
    primeAudio();
    sound.sparkle();
    vibrate(10);
    if (!state.ornaments.length) showToast('脸换好了！试着拖几个挂饰到树上', '✦');
    else showToast('脸放到 3D 树上了', '✦');
    const canvas = $('#mainTree3d');
    if (canvas) {
      const r = canvas.getBoundingClientRect();
      sparkleAt(r.left + r.width * 0.5, r.top + r.height * 0.42, 10);
    }
  }

  function syncFaceFx() {
    faceSession.fx = {
      eyes: fxEyes.checked,
      eyeStrength: Number(fxEyesStrength.value),
      nose: fxNose.checked,
      noseStrength: Number(fxNoseStrength.value),
      lips: fxLips.checked,
      lipStrength: Number(fxLipsStrength.value),
    };
    requestFaceFxPreview();
  }

  function initFaceCropInteraction() {
    [fxEyes, fxNose, fxLips].forEach((el) => el.addEventListener('change', syncFaceFx));
    [fxEyesStrength, fxNoseStrength, fxLipsStrength].forEach((el) => el.addEventListener('input', syncFaceFx));
    cropBox.addEventListener('pointerdown', (e) => {
      if (!faceSession.img) return;
      e.preventDefault();
      faceSession.dragging = true;
      faceSession.startX = e.clientX;
      faceSession.startY = e.clientY;
      faceSession.originX = faceSession.x;
      faceSession.originY = faceSession.y;
      cropBox.setPointerCapture(e.pointerId);
    });
    cropBox.addEventListener('pointermove', (e) => {
      if (!faceSession.dragging) return;
      const r = cropCanvas.getBoundingClientRect();
      const ratio = cropCanvas.width / r.width;
      faceSession.x = faceSession.originX + (e.clientX - faceSession.startX) * ratio;
      faceSession.y = faceSession.originY + (e.clientY - faceSession.startY) * ratio;
      drawFaceCrop();
    });
    const end = () => { faceSession.dragging = false; };
    cropBox.addEventListener('pointerup', end);
    cropBox.addEventListener('pointercancel', end);
    faceZoom.addEventListener('input', () => {
      const prevZoom = faceSession.zoom || 1;
      const nextZoom = Number(faceZoom.value);
      const ratio = nextZoom / prevZoom;
      faceSession.zoom = nextZoom;
      faceSession.x *= ratio;
      faceSession.y *= ratio;
      drawFaceCrop();
    });
  }

  // -----------------------------------------------------------------
  // dock events
  // -----------------------------------------------------------------

  function initDockEvents() {
    $$('.dock-tab').forEach((b) => b.addEventListener('click', () => { primeAudio(); sound.click(); setTab(b.dataset.tab); }));
    themePanel.addEventListener('click', (e) => {
      const card = e.target.closest('[data-theme-card]');
      if (!card) return;
      primeAudio(); sound.click(); setTheme(card.dataset.themeCard);
    });
    actionPanel.addEventListener('click', (e) => {
      const card = e.target.closest('[data-action]');
      if (!card) return;
      primeAudio(); sound.place(); setAction(card.dataset.action);
    });
    if (ornamentTools) {
      ornamentTools.addEventListener('click', (e) => {
        const cmd = e.target.closest('[data-orn]');
        if (!cmd) return;
        primeAudio();
        const kind = cmd.dataset.orn;
        if (kind === 'random') randomOrnament();
        else if (kind === 'undo') undoOrnament();
        else if (kind === 'clear') {
          // 清空是不可逆的：两秒内再点一次才执行
          if (Date.now() - clearArmedAt < 2600) {
            clearArmedAt = 0;
            cmd.textContent = '清空';
            cmd.classList.remove('is-armed');
            clearAllOrnaments();
          } else {
            clearArmedAt = Date.now();
            cmd.textContent = '再点一次清空';
            cmd.classList.add('is-armed');
            setTimeout(() => {
              if (Date.now() - clearArmedAt >= 2600) {
                cmd.textContent = '清空';
                cmd.classList.remove('is-armed');
                clearArmedAt = 0;
              }
            }, 2600);
          }
        }
      });
    }
    initOrnamentDrag();
  }

  // -----------------------------------------------------------------
  // snow
  // -----------------------------------------------------------------

  const snowCanvas = $('#snowCanvas');
  const snowCtx = snowCanvas.getContext('2d');
  let snowW = 0, snowH = 0, snowDpr = 1, snowRaf = 0, snowLast = 0;
  let flakes = [];
  function resizeSnow() {
    const r = stage.getBoundingClientRect();
    snowDpr = Math.min(window.devicePixelRatio || 1, 2);
    snowW = Math.max(1, r.width); snowH = Math.max(1, r.height);
    snowCanvas.width = Math.round(snowW * snowDpr); snowCanvas.height = Math.round(snowH * snowDpr);
    snowCanvas.style.width = `${snowW}px`; snowCanvas.style.height = `${snowH}px`;
    snowCtx.setTransform(snowDpr, 0, 0, snowDpr, 0, 0);
    flakes = Array.from({ length: snowW < 520 ? 34 : 58 }, () => ({
      x: rand(0, snowW), y: rand(0, snowH), r: rand(0.7, 2.2), speed: rand(8, 20), drift: rand(-4, 5), alpha: rand(0.22, 0.65),
    }));
    if (prefersReduced) drawSnow();
  }
  function drawSnow() {
    snowCtx.clearRect(0, 0, snowW, snowH);
    snowCtx.fillStyle = 'rgba(245,251,244,.8)';
    for (const f of flakes) { snowCtx.globalAlpha = f.alpha; snowCtx.beginPath(); snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2); snowCtx.fill(); }
    snowCtx.globalAlpha = 1;
  }
  function snowLoop(now) {
    if (!snowLast) snowLast = now;
    const dt = Math.min(0.05, (now - snowLast) / 1000);
    snowLast = now;
    snowCtx.clearRect(0, 0, snowW, snowH);
    for (const f of flakes) {
      f.y += f.speed * dt; f.x += f.drift * dt;
      if (f.y > snowH + 10) { f.y = -10; f.x = rand(0, snowW); }
      if (f.x < -10) f.x = snowW + 8; else if (f.x > snowW + 10) f.x = -8;
      snowCtx.globalAlpha = f.alpha;
      snowCtx.beginPath(); snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2); snowCtx.fill();
    }
    snowCtx.globalAlpha = 1;
    snowRaf = requestAnimationFrame(snowLoop);
  }
  function startSnow() {
    resizeSnow();
    if (!prefersReduced) { snowLast = 0; cancelAnimationFrame(snowRaf); snowRaf = requestAnimationFrame(snowLoop); }
  }

  // -----------------------------------------------------------------
  // events
  // -----------------------------------------------------------------

  function initFaceEvents() {
    $('#faceBtn').addEventListener('click', openFace);
    $('#faceChooseBtn').addEventListener('click', () => { faceFile.value = ''; faceFile.click(); });
    const cropBoxEl = document.getElementById('cropBox');
    if (cropBoxEl) {
      cropBoxEl.addEventListener('click', () => {
        if (!faceSession.img) { faceFile.value = ''; faceFile.click(); }
      });
    }
    const faceResetBtn = document.getElementById('faceResetBtn');
    if (faceResetBtn) {
      faceResetBtn.addEventListener('click', () => {
        state.faceData = '';
        saveState();
        renderFace();
        closeModal(faceModal);
        showToast('已恢复默认小树脸', '✦');
      });
    }
    faceFile.addEventListener('change', () => loadFaceFile(faceFile.files && faceFile.files[0]));
    faceUseBtn.addEventListener('click', useFace);
    initFaceCropInteraction();
  }

  function initIdentityEvents() {
    $('#identityBtn').addEventListener('click', () => { primeAudio(); openIdentity(); });
    $('#identitySave').addEventListener('click', saveIdentity);
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveIdentity(); });
  }

  // -----------------------------------------------------------------
  // 贺卡：抓一帧 3D 画面，合成成 1080×1350 的卡片
  // -----------------------------------------------------------------
  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = src;
    });
  }

  // 贴图缓存：木头 / 纸 / 缎面，全部来自 CC0 实拍素材
  let uiTexCache = null;
  async function loadUiTextures() {
    if (uiTexCache) return uiTexCache;
    const one = (src) => loadImage(src).catch(() => null);
    const [wood, cardBg] = await Promise.all([
      one('./assets/ui/wood.jpg'),
      one('./assets/ui/card-bg.jpg'),
    ]);
    uiTexCache = { wood, cardBg };
    return uiTexCache;
  }

  function patternOf(g, img, scaleFactor = 1) {
    if (!img) return null;
    const pat = g.createPattern(img, 'repeat');
    if (pat && pat.setTransform && typeof DOMMatrix === 'function') {
      pat.setTransform(new DOMMatrix().scale(scaleFactor));
    }
    return pat;
  }

  // 二维码：指定位置和尺寸
  function drawQrAt(g, url, x, y, size) {
    if (typeof qrcode !== 'function' || !url) return false;
    let qr;
    try {
      qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
    } catch (_) { return false; }
    const count = qr.getModuleCount();
    const quiet = 2;
    const cell = size / (count + quiet * 2);
    g.save();
    g.fillStyle = '#ffffff';
    const pad = 8;
    g.beginPath();
    if (g.roundRect) g.roundRect(x - pad, y - pad, size + pad * 2, size + pad * 2, 10);
    else g.rect(x - pad, y - pad, size + pad * 2, size + pad * 2);
    g.fill();
    g.fillStyle = '#12241c';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) {
          g.fillRect(x + (col + quiet) * cell, y + (row + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
    g.restore();
    return true;
  }

  // 木质画框 + 3D 截图
  function drawFramedPhoto(g, photo, x, y, w, h, woodPat, backdrop = '#0d2a22') {
    const border = 48;
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.5)';
    g.shadowBlur = 34;
    g.shadowOffsetY = 14;
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, 18); else g.rect(x, y, w, h);
    g.fillStyle = '#5a3a1c';
    g.fill();
    g.restore();

    // 木纹框体
    g.save();
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, 18); else g.rect(x, y, w, h);
    g.clip();
    if (woodPat) {
      g.fillStyle = woodPat;
      g.fillRect(x, y, w, h);
    } else {
      g.fillStyle = '#c98a44';
      g.fillRect(x, y, w, h);
    }
    // 暖光 + 边缘暗角，让木框有立体感
    const light = g.createLinearGradient(x, y, x, y + h);
    light.addColorStop(0, 'rgba(255, 226, 170, 0.20)');
    light.addColorStop(0.45, 'rgba(255, 226, 170, 0.0)');
    light.addColorStop(1, 'rgba(60, 30, 8, 0.34)');
    g.fillStyle = light;
    g.fillRect(x, y, w, h);
    // 框内斜切高光，做出立体框边
    g.strokeStyle = 'rgba(255, 232, 186, 0.28)';
    g.lineWidth = 3;
    g.beginPath();
    if (g.roundRect) g.roundRect(x + 6, y + 6, w - 12, h - 12, 14); else g.rect(x + 6, y + 6, w - 12, h - 12);
    g.stroke();
    g.strokeStyle = 'rgba(70, 38, 10, 0.4)';
    g.lineWidth = 2;
    g.beginPath();
    if (g.roundRect) g.roundRect(x + border - 5, y + border - 5, w - (border - 5) * 2, h - (border - 5) * 2, 10);
    else g.rect(x + border - 5, y + border - 5, w - (border - 5) * 2, h - (border - 5) * 2);
    g.stroke();
    g.restore();

    // 内嵌照片
    const px = x + border;
    const py = y + border;
    const pw = w - border * 2;
    const ph = h - border * 2;
    g.save();
    g.beginPath();
    if (g.roundRect) g.roundRect(px, py, pw, ph, 8); else g.rect(px, py, pw, ph);
    g.clip();
    g.fillStyle = backdrop;
    g.fillRect(px, py, pw, ph);
    const cropW = photo.width * 0.74;
    const cropH = photo.height * 0.80;
    const cropX = (photo.width - cropW) / 2;
    const cropY = Math.max(0, (photo.height - cropH) * 0.30);
    const sc = Math.max(pw / cropW, ph / cropH);
    g.drawImage(photo, cropX, cropY, cropW, cropH, px + (pw - cropW * sc) / 2, py + (ph - cropH * sc) / 2, cropW * sc, cropH * sc);
    g.restore();

    // 照片内描边
    g.strokeStyle = 'rgba(255, 238, 205, 0.28)';
    g.lineWidth = 2;
    g.beginPath();
    if (g.roundRect) g.roundRect(px, py, pw, ph, 8); else g.rect(px, py, pw, ph);
    g.stroke();
  }

  // 长图贺卡：上半画框，下半贺卡
  async function makePostcard(shareUrl = '', blessing = '', photoData = '') {
    const api = window.tree3dMain;
    const shot = photoData || (api && typeof api.snapshot === 'function' ? api.snapshot(1500, 1050) : '');
    if (!shot) return null;
    let photo;
    try {
      photo = await loadImage(shot);
    } catch (_) {
      return null;
    }
    const tex = await loadUiTextures();

    const W = 1080;
    const H = 2020;
    const margin = 56;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    const isPaper = state.theme === 'paper';
    const isRoom = state.theme === 'room';

    // 背景
    const grad = g.createLinearGradient(0, 0, 0, H);
    if (isPaper) {
      grad.addColorStop(0, '#f6ecda');
      grad.addColorStop(1, '#dbc39c');
    } else if (isRoom) {
      grad.addColorStop(0, '#46261a');
      grad.addColorStop(1, '#160c08');
    } else {
      grad.addColorStop(0, '#123328');
      grad.addColorStop(1, '#03100c');
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // 星点
    g.save();
    for (let i = 0; i < 150; i++) {
      const sx = Math.random() * W;
      const sy = Math.random() * H * 0.58;
      const r = Math.random() * 1.9 + 0.4;
      g.globalAlpha = 0.12 + Math.random() * 0.45;
      g.fillStyle = isPaper ? '#7a5a2a' : '#f7efdd';
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    const ink = isPaper ? '#3a2a18' : '#fbf3e2';
    const gold = isPaper ? '#8a6a30' : '#e8c374';

    // 标题
    g.textAlign = 'center';
    g.fillStyle = ink;
    g.font = '700 46px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    g.letterSpacing = '5px';
    g.fillText('BE TREE MY FRIEND', W / 2, 124);
    g.letterSpacing = '0px';

    // 上半：画框（近正方形）
    const frameY = 196;
    const frameSize = 968;
    drawFramedPhoto(g, photo, margin, frameY, frameSize, frameSize, patternOf(g, tex.wood, 1.35));

    // 树名
    g.fillStyle = ink;
    g.font = '700 46px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    g.fillText((state.treeName || 'MY TREE').toUpperCase(), W / 2, frameY + frameSize + 74);

    // 下半：贺卡
    const cardX = margin;
    const cardY = frameY + frameSize + 116;
    const cardW = 968;
    const cardH = Math.round(cardW * (tex.cardBg ? tex.cardBg.height / tex.cardBg.width : 0.63));
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.5)';
    g.shadowBlur = 40;
    g.shadowOffsetY = 16;
    g.beginPath();
    if (g.roundRect) g.roundRect(cardX, cardY, cardW, cardH, 20); else g.rect(cardX, cardY, cardW, cardH);
    g.fillStyle = '#FBF3DF';
    g.fill();
    g.restore();

    // 贺卡底图（用户提供的实拍贺卡）
    g.save();
    g.beginPath();
    if (g.roundRect) g.roundRect(cardX, cardY, cardW, cardH, 18); else g.rect(cardX, cardY, cardW, cardH);
    g.clip();
    if (tex.cardBg) {
      g.drawImage(tex.cardBg, cardX, cardY, cardW, cardH);
    } else {
      g.fillStyle = '#FBF3DF';
      g.fillRect(cardX, cardY, cardW, cardH);
    }
    g.restore();

    // 卡边
    g.strokeStyle = 'rgba(150, 112, 56, 0.35)';
    g.lineWidth = 2;
    g.beginPath();
    if (g.roundRect) g.roundRect(cardX, cardY, cardW, cardH, 18); else g.rect(cardX, cardY, cardW, cardH);
    g.stroke();

    // 寄语（居中）
    const bless = String(blessing || '').trim().slice(0, 50);
    const textTop = cardY + cardH * 0.44;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(58, 36, 16, 0.92)';
    g.font = 'italic 400 42px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    const lines = wrapText(g, bless || 'Merry Christmas', cardW - 160, 3);
    const lineH = 58;
    lines.forEach((line, i) => g.fillText(line, W / 2, textTop + 46 + i * lineH));

    g.fillStyle = 'rgba(150, 106, 40, 0.9)';
    g.font = '500 20px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    g.letterSpacing = '10px';
    g.fillText('MERRY CHRISTMAS', W / 2, textTop + 46 + lines.length * lineH + 34);
    g.letterSpacing = '0px';

    // 署名区：左边一行字，右边二维码
    const qrSize = 138;
    const qrX = cardX + cardW - 54 - qrSize;
    const qrY = cardY + cardH - 50 - qrSize;
    const drew = drawQrAt(g, shareUrl, qrX, qrY, qrSize);
    if (drew) {
      g.textAlign = 'right';
      g.fillStyle = 'rgba(58, 36, 16, 0.85)';
      g.font = '500 26px "PingFang SC", "Hiragino Sans GB", sans-serif';
      g.fillText('扫码看这棵圣诞树', qrX - 26, qrY + qrSize - 46);
      g.fillStyle = 'rgba(150, 106, 40, 0.75)';
      g.font = '500 15px "Iowan Old Style", Georgia, serif';
      g.letterSpacing = '4px';
      g.fillText('SCAN TO SEE MY TREE', qrX - 26, qrY + qrSize - 18);
      g.letterSpacing = '0px';
    }

    // 左下角署名
    const d = new Date();
    const dateStr = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    g.textAlign = 'left';
    g.fillStyle = 'rgba(120, 84, 38, 0.8)';
    g.font = '500 14px "Iowan Old Style", Georgia, serif';
    g.letterSpacing = '2px';
    g.fillText('BE TREE MY FRIEND', cardX + 48, cardY + cardH - 52);
    g.letterSpacing = '0px';
    g.fillStyle = 'rgba(120, 84, 38, 0.6)';
    g.font = '400 16px "Iowan Old Style", Georgia, serif';
    g.fillText(dateStr, cardX + 48, cardY + cardH - 26);

    return c.toDataURL('image/png');
  }

  // 黄白色贺卡 + 红色打结绸带；寄语写在卡面上
  function drawGreetingCard(g, x, y, w, h, bless, rotate, isPaper) {
    const round = (ctx, rx, ry, rw, rh, r) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, r);
      else ctx.rect(rx, ry, rw, rh);
    };
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.rotate(rotate);

    // 投影
    g.shadowColor = 'rgba(0, 0, 0, 0.42)';
    g.shadowBlur = 30;
    g.shadowOffsetY = 12;
    const body = g.createLinearGradient(0, -h / 2, 0, h / 2);
    body.addColorStop(0, '#FFFBEF');
    body.addColorStop(0.55, '#FBF1D6');
    body.addColorStop(1, '#F1E0B6');
    round(g, -w / 2, -h / 2, w, h, 14);
    g.fillStyle = body;
    g.fill();
    g.shadowColor = 'transparent';

    // 纸边
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(150, 112, 56, 0.36)';
    round(g, -w / 2, -h / 2, w, h, 14);
    g.stroke();
    round(g, -w / 2 + 7, -h / 2 + 7, w - 14, h - 14, 10);
    g.strokeStyle = 'rgba(150, 112, 56, 0.18)';
    g.stroke();

    // 红绸带：竖向 + 横向，十字在左上
    const bandW = 22;
    const vx = -w / 2 + w * 0.30;
    const hy = -h / 2 + h * 0.30;
    const ribbon = g.createLinearGradient(vx - bandW / 2, 0, vx + bandW / 2, 0);
    ribbon.addColorStop(0, '#8f231c');
    ribbon.addColorStop(0.45, '#c8352a');
    ribbon.addColorStop(1, '#9d2a22');
    g.fillStyle = ribbon;
    g.fillRect(vx - bandW / 2, -h / 2, bandW, h);
    const ribbonH = g.createLinearGradient(0, hy - bandW / 2, 0, hy + bandW / 2);
    ribbonH.addColorStop(0, '#8f231c');
    ribbonH.addColorStop(0.45, '#c8352a');
    ribbonH.addColorStop(1, '#9d2a22');
    g.fillStyle = ribbonH;
    g.fillRect(-w / 2, hy - bandW / 2, w, bandW);

    // 绸带高光
    g.globalAlpha = 0.22;
    g.fillStyle = '#ff9d8a';
    g.fillRect(vx - bandW / 2 + 3, -h / 2, 4, h);
    g.fillRect(-w / 2, hy - bandW / 2 + 3, w, 4);
    g.globalAlpha = 1;

    // 蝴蝶结（两个环 + 结 + 两条飘带）
    const bowX = vx;
    const bowY = hy;
    g.fillStyle = '#b62c22';
    g.strokeStyle = 'rgba(90, 18, 14, 0.45)';
    g.lineWidth = 1.5;
    // 左环
    g.save();
    g.beginPath();
    g.ellipse(bowX - 30, bowY - 4, 30, 17, -0.35, 0, Math.PI * 2);
    g.fill(); g.stroke();
    g.restore();
    // 右环
    g.save();
    g.beginPath();
    g.ellipse(bowX + 30, bowY - 4, 30, 17, 0.35, 0, Math.PI * 2);
    g.fill(); g.stroke();
    g.restore();
    // 飘带
    g.beginPath();
    g.moveTo(bowX - 6, bowY + 8);
    g.quadraticCurveTo(bowX - 30, bowY + 46, bowX - 46, bowY + 40);
    g.quadraticCurveTo(bowX - 24, bowY + 30, bowX - 6, bowY + 20);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(bowX + 6, bowY + 8);
    g.quadraticCurveTo(bowX + 34, bowY + 44, bowX + 50, bowY + 34);
    g.quadraticCurveTo(bowX + 26, bowY + 26, bowX + 6, bowY + 18);
    g.closePath(); g.fill();
    // 结
    g.beginPath();
    g.ellipse(bowX, bowY, 13, 11, 0, 0, Math.PI * 2);
    g.fillStyle = '#cf3a2c';
    g.fill(); g.stroke();

    // 寄语写在绸带右侧的卡面
    const textLeft = vx + bandW / 2 + 20;
    const textRight = w / 2 - 26;
    const textW = textRight - textLeft;
    g.save();
    g.beginPath();
    g.rect(textLeft - 6, -h / 2 + 12, textW + 12, h - 24);
    g.clip();
    g.textAlign = 'left';
    g.fillStyle = 'rgba(58, 36, 16, 0.92)';
    const body16 = bless || 'Merry Christmas';
    g.font = 'italic 400 25px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    const lines = wrapText(g, body16, textW, 3);
    const lineH = 34;
    const startY = -((lines.length - 1) * lineH) / 2 + 4;
    lines.forEach((line, i) => g.fillText(line, textLeft, startY + i * lineH));
    g.restore();

    // 卡面小字
    g.textAlign = 'right';
    g.fillStyle = 'rgba(150, 106, 40, 0.85)';
    g.font = '500 15px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    g.fillText('MERRY CHRISTMAS', w / 2 - 26, h / 2 - 22);
    g.restore();
  }

  // 按宽度折行（中文逐字，英文按词），最多 maxLines 行，超出加省略号
  function wrapText(g, text, maxWidth, maxLines) {
    const chars = Array.from(text);
    const lines = [];
    let line = '';
    for (const ch of chars) {
      const next = line + ch;
      if (g.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = ch;
        if (lines.length === maxLines) { line = ''; break; }
      } else {
        line = next;
      }
    }
    if (line && lines.length < maxLines) lines.push(line);
    else if (line && lines.length === maxLines) {
      lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
    }
    return lines;
  }

  // 用 qrcode.js 直接画方块，不需要额外的图片加载
  function drawCardQr(g, url, W, H, margin, isPaper, ink, gold) {
    if (typeof qrcode !== 'function') return;
    let qr;
    try {
      qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
    } catch (_) { return; }
    const count = qr.getModuleCount();
    const size = 180;
    const quiet = 2;
    const cell = size / (count + quiet * 2);
    const x0 = W - margin - size;
    // 放在页脚细线之上，避免和日期打架
    const y0 = H - 150 - size;

    g.save();
    // 白底圆角块，保证在深色卡面上也能扫
    const pad = 10;
    g.fillStyle = '#ffffff';
    g.beginPath();
    if (g.roundRect) g.roundRect(x0 - pad, y0 - pad, size + pad * 2, size + pad * 2, 14);
    else g.rect(x0 - pad, y0 - pad, size + pad * 2, size + pad * 2);
    g.fill();
    g.fillStyle = '#101010';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (!qr.isDark(r, c)) continue;
        g.fillRect(
          Math.round(x0 + (c + quiet) * cell),
          Math.round(y0 + (r + quiet) * cell),
          Math.ceil(cell),
          Math.ceil(cell),
        );
      }
    }
    g.fillStyle = isPaper ? 'rgba(90,64,30,0.72)' : 'rgba(255,240,205,0.62)';
    g.font = '500 18px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.textAlign = 'right';
    g.fillText('扫码看这棵树', x0 + size + pad, y0 - 16);
    g.restore();
  }

  const SHARE_KEY = 'tree-me-share-v1';
  let shareCache = null;

  function shareSignature() {
    return JSON.stringify([
      state.treeName, state.theme, state.action,
      (state.faceData || '').length,
      state.blessing || '',
      (() => {
        const v = window.tree3dMain && window.tree3dMain.getView ? window.tree3dMain.getView() : null;
        return v ? [v.azimuth, v.polar, v.distance, v.spin || 0].map((x) => Number(x).toFixed(2)).join(',') : '';
      })(),
      // 脸的哈希（不是长度：两张差不多大的脸不能撞车）
      (() => {
        let h = 5381;
        const str = state.faceData || '';
        for (let i = 0; i < str.length; i += 7) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
        return `${str.length}:${h.toString(16)}`;
      })(),
      // 挂点坐标也要进签名：同一件挂饰换枝头 = 新快照
      state.ornaments.map((o) => {
        const a = o.anchor || {};
        const loc = Array.isArray(a.local) ? a.local.map((n) => Number(n).toFixed(3)).join(',') : '';
        return `${o.id}:${o.uid || ''}:${a.bone || ''}:${loc}`;
      }),
    ]);
  }

  // 把过大的脸图压到服务端能接受的大小（老的 PNG 数据也能救回来）
  async function prepareFaceForShare(dataUrl) {
    const raw = dataUrl || '';
    if (!raw) return '';
    if (raw.length <= 180000) return raw;
    try {
      const img = await loadImage(raw);
      const size = 384;
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const g = c.getContext('2d');
      const s = Math.max(size / img.width, size / img.height);
      g.drawImage(img, (size - img.width * s) / 2, (size - img.height * s) / 2, img.width * s, img.height * s);
      return c.toDataURL('image/jpeg', 0.85);
    } catch (_) {
      return '';
    }
  }

  // 等挂饰复原完成（刷新后是异步逐件还原的，太早拍/分享会漏挂饰）
  async function whenOrnamentsSettled(timeoutMs = 8000) {
    const t0 = performance.now();
    while (restoring && performance.now() - t0 < timeoutMs) {
      await new Promise((r) => setTimeout(r, 120));
    }
    return !restoring;
  }

  let shareDisabled = false;
  let shareErrorText = '';
  async function ensureShare() {
    if (shareDisabled) return null;
    const cfg = window.TREE_ME_CONFIG || {};
    // 同源部署（服务器同时托管页面和接口）时不用填 shareApi
    const sameOrigin = /^https?:$/.test(location.protocol) ? location.origin : '';
    const api = (cfg.shareApi || sameOrigin || '').replace(/\/+$/, '');
    if (!api) return null;
    const sig = shareSignature();
    if (shareCache && shareCache.sig === sig && shareCache.url) return shareCache;
    const orn = ornApi();
    if (!orn || !orn.ready) return null;
    await whenOrnamentsSettled();
    // 以存档为准取挂饰：场景复原是异步的，不能只信 orn.list()
    const liveList = orn && typeof orn.list === 'function' ? orn.list() : [];
    const liveByUid = new Map(liveList.map((o) => [o.uid, o]));
    const savedRecords = Array.isArray(state.ornaments) ? state.ornaments : [];
    const ornamentsForShare = savedRecords
      .map((rec) => {
        const live = liveByUid.get(rec.uid);
        const anchor = (live && live.anchor) || rec.anchor;
        return anchor && rec.id ? { id: rec.id, uid: rec.uid, anchor } : null;
      })
      .filter(Boolean);
    // 存档里没有但场景里有的（极端情况）也补上
    for (const live of liveList) {
      if (!ornamentsForShare.some((o) => o.uid === live.uid)) {
        ornamentsForShare.push({ id: live.id, uid: live.uid, anchor: live.anchor });
      }
    }
    window.__lastShareOrn = { saved: savedRecords.length, live: liveList.length, sent: ornamentsForShare.length };
    const faceForShare = await prepareFaceForShare(state.faceData);
    const payload = {
      name: state.treeName || 'MY TREE',
      theme: state.theme,
      action: state.action,
      face: faceForShare,
      blessing: (state.blessing || '').slice(0, 50),
      view: window.tree3dMain && typeof window.tree3dMain.getView === 'function' ? window.tree3dMain.getView() : null,
      ornaments: ornamentsForShare,
      author: (window.TREE_ME_CONFIG || {}).author || null,
    };
    try {
      const res = await fetch(`${api.replace(/\/+$/, '')}/api/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 429) {
          shareErrorText = err.hint || '做得有点多，歇一会儿再试。';
          showToast(shareErrorText, '!');
        } else if (res.status === 503 || err.error === 'capacity') {
          // 站点额度用完：明确告诉用户图还在本地，别以为白做了
          shareErrorText = err.hint || '今天的额度用完了，明天再来。图还在本地，可以先存下来。';
          showToast(shareErrorText, '!');
        } else {
          shareErrorText = err.hint || err.error || '服务器暂时不可用。';
        }
        // 404/501 说明这台机器上没挂接口（纯静态托管）——别再重试了
        if (res.status === 404 || res.status === 501) shareDisabled = true;
        return null;
      }
      const data = await res.json();
      const url = data.url || `${location.origin}/view.html?id=${data.id}`;
      shareCache = { sig, id: data.id, url };
      try { localStorage.setItem(SHARE_KEY, JSON.stringify(shareCache)); } catch (_) {}
      return shareCache;
    } catch (_) {
      shareErrorText = '网络没连上服务器，检查一下网络。';
      return null;
    }
  }

  function updateBgmButton() {
    const btn = document.getElementById('bgmBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(!!state.bgm));
    btn.classList.toggle('is-off', !state.bgm);
  }

  // ---- 摇一摇：手机上最像玩具的一下 ------------------------------------
  function initShake(retry = 0) {
    // wind() 挂在挂饰 API 上，不在 tree3dMain 上；
    // 而 tree3dOrnaments 是在模块末尾才赋值的，ready 事件时可能还没有，所以要重试
    const orn = window.tree3dOrnaments;
    if (!orn || typeof orn.wind !== 'function') {
      if (retry < 25) setTimeout(() => initShake(retry + 1), 200);
      return;
    }
    if (!window.matchMedia || !window.matchMedia('(hover: none) and (pointer: coarse)').matches) return;

    let lastShake = 0;
    let lastMag = 0;
    let armed = false;
    const THRESHOLD = 16;       // 加速度突变阈值（m/s^2）
    const COOLDOWN = 1200;

    const onMotion = (e) => {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a || a.x == null) return;
      const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      const delta = Math.abs(mag - lastMag);
      lastMag = mag;
      const now = Date.now();
      if (delta > THRESHOLD && now - lastShake > COOLDOWN) {
        lastShake = now;
        const dir = Math.random() > 0.5 ? 1 : -1;
        orn.wind(0.42 * dir, 0.05, 0.22 * dir);
        sound.place();
        sparkleAt(window.innerWidth / 2, window.innerHeight * 0.45, 6);
        if (now - (window.__lastShakeToast || 0) > 9000) {
          window.__lastShakeToast = now;
          showToast('摇一摇，挂饰全在晃', '✦');
        }
      }
    };

    const start = () => {
      if (armed) return;
      armed = true;
      window.addEventListener('devicemotion', onMotion, { passive: true });
    };

    // 先无条件挂监听（没授权时浏览器不会投递事件，无害）；
    // 如果环境要求授权（iOS 13+），再在第一次触摸时补一次申请。
    start();
    const Motion = window.DeviceMotionEvent;
    if (Motion && typeof Motion.requestPermission === 'function') {
      const ask = async () => {
        try { await Motion.requestPermission(); } catch (_) {}
        window.removeEventListener('pointerdown', ask);
      };
      window.addEventListener('pointerdown', ask, { once: true });
    }
  }

  // ---- 树被推离画面中心时，浮一个「回到树前」 ---------------------------
  function initRecenter() {
    const btn = document.getElementById('recenterBtn');
    const api = window.tree3dMain;
    if (!btn || !api || typeof api.treeNdc !== 'function') return;
    let on = false;
    setInterval(() => {
      const p = api.treeNdc();
      const off = p && (Math.abs(p.x) > 0.34 || Math.abs(p.y) > 0.62);
      if (off === on) return;
      on = off;
      btn.hidden = false;
      btn.classList.toggle('is-on', off);
      if (!off) setTimeout(() => { if (!btn.classList.contains('is-on')) btn.hidden = true; }, 220);
    }, 400);
    btn.addEventListener('click', () => {
      api.resetView();
      sound.click();
    });
  }

  function initMobileHint() {
    const coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (stageHint) {
      stageHint.textContent = coarse
        ? '单指转树，双指缩放，双击复位'
        : '拖动转树，滚轮缩放，双击复位';
    }
  }

  function initModalEvents() {
    initMobileHint();
    updateBgmButton();
    // 货架左右翻页箭头（PC 端没法横滑）
    const dockPanels = document.querySelector('.dock-panels');
    const arrowPrev = $('#dockPrev');
    const arrowNext = $('#dockNext');
    const activeTrack = () => document.querySelector('.dock-panel.is-active .ornament-track, .dock-panel.is-active .action-track, .dock-panel.is-active .theme-track');
    const syncArrows = () => {
      const track = activeTrack();
      if (!track || !arrowPrev || !arrowNext) return;
      const canScroll = track.scrollWidth > track.clientWidth + 4;
      arrowPrev.hidden = !canScroll || track.scrollLeft < 8;
      arrowNext.hidden = !canScroll || track.scrollLeft > track.scrollWidth - track.clientWidth - 8;
    };
    const pageScroll = (dir) => {
      const track = activeTrack();
      if (!track) return;
      sound.click();
      track.scrollBy({ left: dir * Math.max(120, track.clientWidth * 0.72), behavior: 'smooth' });
      setTimeout(syncArrows, 320);
    };
    if (arrowPrev) arrowPrev.addEventListener('click', () => pageScroll(-1));
    if (arrowNext) arrowNext.addEventListener('click', () => pageScroll(1));
    if (dockPanels) {
      dockPanels.addEventListener('scroll', syncArrows, { passive: true, capture: true });
      // 桌面端鼠标悬停在底部货架上时，直接用滚轮横向浏览挂饰/动作
      dockPanels.addEventListener('wheel', (e) => {
        const track = activeTrack();
        if (!track || track.scrollWidth <= track.clientWidth + 4) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          track.scrollLeft += e.deltaY;
          syncArrows();
        }
      }, { passive: false });
      window.addEventListener('resize', syncArrows);
      // 面板内容变化后（换页 / 换主题 / 挂饰增删）重新评估
      const mo = new MutationObserver(() => setTimeout(syncArrows, 60));
      mo.observe(dockPanels, { childList: true, subtree: true });
      document.querySelectorAll('.dock-tab').forEach((b) => b.addEventListener('click', () => setTimeout(syncArrows, 80)));
    }
    setTimeout(syncArrows, 600);
    $$('[data-close]').forEach((el) => {
      el.addEventListener('click', () => {
        const kind = el.dataset.close;
        const map = { face: faceModal, identity: identityModal, info: infoModal, card: cardModal };
        if (map[kind]) closeModal(map[kind]);
      });
    });
    $('#infoBtn').addEventListener('click', () => {
    const badge = document.getElementById('introBadge');
    if (badge) badge.hidden = true;      // 帮助入口不是「第一次来」
    openModal(infoModal);
  });
    const introFaceBtn = $('#introFace');
    if (introFaceBtn) {
      introFaceBtn.addEventListener('click', () => {
        closeModal(infoModal);
        markIntroSeen();
        setTimeout(() => { if (typeof openFace === 'function') openFace(); }, 120);
      });
    }
    const introLaterBtn = $('#introLater');
    if (introLaterBtn) {
      introLaterBtn.addEventListener('click', () => { closeModal(infoModal); markIntroSeen(); });
    }
    soundBtn.addEventListener('click', () => {
      primeAudio();
      state.sound = !state.sound;
      sound.setEnabled(state.sound);
      if (!state.sound) sound.stopBgm();
      else if (state.bgm) sound.startBgm();
      saveState();
      updateSoundButton();
      if (state.sound) sound.sparkle();
      showToast(state.sound ? '音效已打开。' : '音效已关闭。', state.sound ? '♪' : '—');
    });
    // 背景音乐开关
    const bgmBtn = $('#bgmBtn');
    if (bgmBtn) {
      bgmBtn.addEventListener('click', () => {
        primeAudio();
        state.bgm = !state.bgm;
        if (state.bgm && state.sound) sound.startBgm();
        else sound.stopBgm();
        saveState();
        updateBgmButton();
        showToast(state.bgm ? '背景音乐已打开。' : '背景音乐已关闭。', state.bgm ? '♪' : '—');
      });
    }
    // 贺卡
    const cardBtn = $('#cardBtn');
    if (cardBtn) {
      cardBtn.addEventListener('click', async () => {
        primeAudio();
        sound.card();
        cardBtn.disabled = true;
        try {
          // 首次预览只出「照片 + 树名」；二维码和寄语在「分享这棵树」那一步才加
          const api3d = window.tree3dMain;
          if (restoring) {
            showToast('正在把挂饰摆好…', '✦');
            await whenOrnamentsSettled();
          }
          cardPhoto = api3d && typeof api3d.snapshot === 'function' ? api3d.snapshot(1500, 1050) : '';
          cardPhotoAction = state.action;
          const url = await makePostcard('', '', cardPhoto);
          if (!url) { showToast('拍照失败了，再试一次。', '!'); return; }
          cardShot = url;
          const img = $('#cardPreview');
          if (img) img.src = url;
          renderCardActions();
          cardHasQR = false;
          applyCardStage();
          syncReshootBtn();
          syncCardSpec();
          const badge = document.getElementById('introBadge'); if (badge) badge.hidden = true;
          if (shareInfo) shareInfo.hidden = true;
          if (shareInfoBtn) shareInfoBtn.setAttribute('aria-expanded', 'false');
          if (shareResult) shareResult.hidden = true;
          if (blessingInput) {
            blessingInput.value = state.blessing || '';
            syncBlessingCount();
          }
          openModal(cardModal);
          checkCapacityHint();
          sound.sparkle();
        } finally {
          cardBtn.disabled = false;
        }
      });
    }
    // 站点额度提醒：快用完时在贺卡下方给一句话，别让用户最后一刻才发现
    async function checkCapacityHint() {
      const el = document.getElementById('cardQuotaHint');
      if (!el) return;
      const cfg = window.TREE_ME_CONFIG || {};
      const base = cfg.shareApi || '';
      try {
        const res = await fetch(base + '/api/stats', { cache: 'no-store' });
        if (!res.ok) return;
        const st = await res.json();
        if (st && st.warn) {
          el.textContent = `今天已经种了 ${st.today} 棵树，快到上限了，做完记得先存图`;
          el.hidden = false;
        } else {
          el.hidden = true;
        }
      } catch (_) { /* 没网就不提示 */ }
    }

    function downloadCard() {
      if (!cardShot) return;
      const a = document.createElement('a');
      a.href = cardShot;
      a.download = `tree-me-${(state.treeName || 'tree').replace(/\s+/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(cardHasQR ? '分享图已保存' : '静图已保存', '✦');
    }

    const dl = $('#cardDownload');
    if (dl) {
      dl.addEventListener('click', async () => {
        if (!cardShot) return;
        if (!cardHasQR) { downloadCard(); return; }
        const url = (shareCache && shareCache.url) || '';
        if (!url) { showToast('还没有链接，先点「生成二维码贺卡」', '!'); return; }
        const ok = await copyText(url);
        showToast(ok ? '链接已复制，去粘贴给朋友' : '复制失败了，长按链接手动复制', ok ? '✦' : '!');
      });
    }
    // ---- 贺卡页里的动作选择器 -------------------------------------------
    const cardActionsEl = $('#cardActions');

    function syncCardActions() {
      if (!cardActionsEl) return;
      let activeEl = null;
      cardActionsEl.querySelectorAll('.card-action').forEach((el) => {
        const on = el.dataset.action === state.action;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', String(on));
        if (on) activeEl = el;
      });
      // 当前动作可能在横向滚动区外面，滚进来
      if (activeEl) {
        try { activeEl.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (_) {}
      }
    }

    function renderCardActions() {
      if (!cardActionsEl || cardActionsEl.dataset.ready === '1') { syncCardActions(); return; }
      const frag = document.createDocumentFragment();
      for (const [key, meta] of Object.entries(ACTIONS)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'card-action';
        b.dataset.action = key;
        const g = document.createElement('span');
        g.className = 'card-action-glyph';
        g.textContent = meta.glyph;
        const t = document.createElement('span');
        t.textContent = meta.name;
        b.append(g, t);
        b.addEventListener('click', () => pickCardAction(key));
        frag.appendChild(b);
      }
      cardActionsEl.appendChild(frag);
      cardActionsEl.dataset.ready = '1';
      syncCardActions();
      // 布局完成后立刻校正左右箭头的禁用/隐藏状态
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => updateCardArrowState());
    }

    const actionHintEl = $('#cardActionHint');

    // 只切换动作，不立刻重拍：等点「分享」/「保存」时再按新动作拍一次，
    // 否则每点一下都闪一张新图，很晕。
    function pickCardAction(key) {
      if (!ACTIONS[key]) return;
      if (key === state.action) {
        // 同一动作再点一次 = 重播一遍，方便当场看效果
        const m3 = window.tree3dMain;
        if (m3 && typeof m3.playAction === 'function') m3.playAction(key, true);
        return;
      }
      setAction(key);
      syncCardActions();
      if (actionHintEl) {
        actionHintEl.textContent = `扫码后树会跳「${ACTIONS[key].name}」，这张照片不变`;
      }
      if (shareResult) shareResult.hidden = true;
      if (shareError) shareError.hidden = true;
      invalidateQr();
      syncReshootBtn();
    }

    // 动作或寄语一改，旧二维码就和新内容对不上了：作废它，主按钮回到「生成二维码贺卡」
    function invalidateQr() {
      if (!cardHasQR) return;
      cardHasQR = false;
      applyCardStage();
      if (shareResult) shareResult.hidden = true;
      const im = $('#cardPreview');
      if (im && cardPhoto) {
        makePostcard('', state.blessing || '', cardPhoto).then((url) => {
          if (!url) return;
          cardShot = url;
          im.src = url;
        });
      }
    }

    // 明确点了「重拍」才重新截一张（按当前动作）
    async function reshootWithCurrent() {
      const api3d = window.tree3dMain;
      if (!api3d || typeof api3d.snapshot !== 'function') return;
      cardPhoto = api3d.snapshot(1500, 1050);
      cardPhotoAction = state.action;
      const qr = cardHasQR && shareCache ? shareCache.url : '';
      const url = await makePostcard(qr, state.blessing || '', cardPhoto);
      if (!url) return;
      cardShot = url;
      const img = $('#cardPreview');
      if (img) img.src = url;
      if (shareResult) shareResult.hidden = true;
      syncReshootBtn();
      showToast(`已按「${ACTIONS[state.action].name}」重拍`, '✦');
    }

    async function ensurePhotoMatchesAction() {
      if (state.action === cardPhotoAction) return;
      const api3d = window.tree3dMain;
      if (!api3d || typeof api3d.snapshot !== 'function') return;
      await new Promise((r) => setTimeout(r, 700));   // 等一下，让动作进入画面
      window.__reshootCount = (window.__reshootCount || 0) + 1;
      cardPhoto = api3d.snapshot(1500, 1050);
      cardPhotoAction = state.action;
    }

    // 动作条左右箭头（桌面端没法横向滑动）
    const cardActionsRow = $('#cardActions');
    const cardArrowPrev = $('#cardArrowPrev');
    const cardArrowNext = $('#cardArrowNext');
    function updateCardArrowState() {
      if (!cardActionsRow) return;
      const max = cardActionsRow.scrollWidth - cardActionsRow.clientWidth;
      const canScroll = max > 4;
      if (cardArrowPrev) {
        cardArrowPrev.hidden = !canScroll;
        cardArrowPrev.disabled = cardActionsRow.scrollLeft <= 2;
      }
      if (cardArrowNext) {
        cardArrowNext.hidden = !canScroll;
        cardArrowNext.disabled = cardActionsRow.scrollLeft >= max - 2;
      }
    }
    if (cardActionsRow) {
      cardActionsRow.addEventListener('scroll', updateCardArrowState, { passive: true });
      window.addEventListener('resize', updateCardArrowState);
    }
    if (cardArrowPrev) {
      cardArrowPrev.addEventListener('click', () => {
        cardActionsRow.scrollBy({ left: -160, behavior: 'smooth' });
      });
    }
    if (cardArrowNext) {
      cardArrowNext.addEventListener('click', () => {
        cardActionsRow.scrollBy({ left: 160, behavior: 'smooth' });
      });
    }

    const cardReshootBtn = $('#cardReshoot');
    if (cardReshootBtn) cardReshootBtn.addEventListener('click', () => { reshootWithCurrent(); });

    const share = $('#cardShare');
    const shareInfoBtn = $('#shareInfoBtn');
    const shareInfo = $('#shareInfo');
    const shareResult = $('#shareResult');
    const shareUrlInput = $('#shareUrl');
    const blessingInput = $('#blessingInput');
    const blessingCount = $('#blessingCount');
    let shareBusy = false;
  let galaxyClicks = 0;

    function syncBlessingCount() {
      if (!blessingInput || !blessingCount) return;
      const n = blessingInput.value.length;
      blessingCount.textContent = `${n}/50`;
      blessingCount.classList.toggle('is-max', n >= 50);
    }
    if (blessingInput) {
      blessingInput.value = state.blessing || '';
      syncBlessingCount();
      blessingInput.addEventListener('input', () => {
        if (blessingInput.value.length > 50) blessingInput.value = blessingInput.value.slice(0, 50);
        state.blessing = blessingInput.value;
        saveState();                      // 寄语要进存档，刷新后不能丢
        syncBlessingCount();
        // 改了寄语，旧二维码就和图对不上了：先作废，再重绘不带码的预览
        invalidateQr();
        clearTimeout(blessTimer);
        blessTimer = setTimeout(async () => {
          if (!cardPhoto) return;
          const url = await makePostcard('', state.blessing, cardPhoto);
          if (!url) return;
          cardShot = url;
          const im = $('#cardPreview');
          if (im) im.src = url;
        }, 350);
      });
    }

    if (shareInfoBtn && shareInfo) {
      shareInfoBtn.addEventListener('click', () => {
        // 暗号：寄语里写 12138，连点这个 i 三次，银河战舰会轰鸣
        const hasCode = String(state.blessing || '').includes('12138');
        if (hasCode) {
          galaxyClicks += 1;
          if (galaxyClicks >= 3) {
            galaxyClicks = 0;
            unlockGalaxy();
            return;
          }
          showToast(`…${galaxyClicks}/3`, '✦');
          return;
        }
        galaxyClicks = 0;
        const open = shareInfo.hidden;
        shareInfo.hidden = !open;
        shareInfoBtn.setAttribute('aria-expanded', String(open));
      });
    }

    // 银河战舰：三次点击之后解锁
    function unlockGalaxy() {
      const first = !state.galaxyUnlocked;
      state.galaxyUnlocked = true;
      state.eggUnlocked = true;
      state.theme = 'galaxy';
      saveState();
      applyTheme();
      renderThemePanel();
      renderOrnamentPanel();
      closeModal(cardModal);
      setTimeout(() => setTab('galaxy'), 1200);
      sound.sparkle();
      showGalaxyRumble();
      if (first) setTimeout(() => showToast('银河战舰成员已登舰', '✦'), 1900);
    }

    // 轰鸣：整屏震动 + 一行大字
    function showGalaxyRumble() {
      const el = document.createElement('div');
      el.className = 'galaxy-rumble';
      el.innerHTML = '<b>银河战舰开始轰鸣</b><small>GALAXY BATTLESHIP ONLINE</small>';
      document.body.appendChild(el);
      document.body.classList.add('is-rumble');
      setTimeout(() => document.body.classList.remove('is-rumble'), 900);
      setTimeout(() => {
        el.classList.add('is-out');
        setTimeout(() => el.remove(), 520);
      }, 1700);
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (_) { /* 微信里 clipboard 常被拦，走兜底 */ }
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (_) { return false; }
    }

    // 点「分享这棵树」：存服务器 → 用照片 + 寄语 + 二维码重新出一张图
    if (share) {
      share.addEventListener('click', async () => {
        if (!cardShot || shareBusy) return;
        if (cardHasQR) { downloadCard(); return; }
        shareBusy = true;
        const label = share.textContent;
        share.textContent = '正在生成…';
        share.disabled = true;
        try {
          const blessing = (blessingInput ? blessingInput.value : state.blessing || '').trim().slice(0, 50);
          state.blessing = blessing;
          // 照片就是打开贺卡时拍的那一张，分享/换动作都不重拍
          const shared = await ensureShare();
          if (shareError) {
            if (shared && shared.url) { shareError.hidden = true; shareError.textContent = ''; }
            else {
              shareError.textContent = shareErrorText || '链接没生成，二维码加不上。检查网络后再试一次。';
              shareError.hidden = false;
            }
          }
          if (!shared || !shared.url) {
            // 不生成没有二维码的图，避免让用户以为分享成功了
            showToast(shareErrorText || '没连上服务器，再试一次。', '!');
            return;
          }
          const sentOrn = (window.__lastShareOrn && window.__lastShareOrn.sent) || 0;
          if (sentOrn === 0 && (state.ornaments || []).length === 0) {
            showToast('这棵树还没挂饰，分享出去是空的', '!');
          }
          const url = await makePostcard(shared.url, blessing, cardPhoto);
          if (!url) { showToast('生成失败了，再试一次。', '!'); return; }
          cardShot = url;
          const img = $('#cardPreview');
          if (img) img.src = url;

          if (shared && shared.url) {
            if (shareUrlInput) shareUrlInput.value = shared.url;
            if (shareResult) shareResult.hidden = false;
            if (shareInfo) shareInfo.hidden = true;
            if (shareInfoBtn) shareInfoBtn.setAttribute('aria-expanded', 'false');
            cardHasQR = true;
            applyCardStage();
            const im2 = $('#cardPreview');
            if (im2) {
              im2.classList.remove('is-flash');
              void im2.offsetWidth;
              im2.classList.add('is-flash');
            }
            showToast('已加上寄语和二维码！长按上图保存，或复制链接发给朋友', '✦');
          } else {
            showToast('没连上服务器，已生成无二维码的图。', '!');
          }
          // 结果行可能在折叠线以下，滚过去
          try { (img || shareResult).scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (_) {}
          sound.sparkle();
        } catch (err) {
          console.error('[share]', err);
          showToast('生成分享图时出错了，再试一次。', '!');
        } finally {
          shareBusy = false;
          share.disabled = false;
          // 不要恢复旧文案：生成成功后主按钮要变成「保存分享图」
          applyCardStage();
        }
      });
    }

    const shareCopy = $('#shareCopy');
    if (shareCopy) {
      shareCopy.addEventListener('click', async () => {
        const url = (shareCache && shareCache.url) || (shareUrlInput ? shareUrlInput.value : '');
        if (!url) { showToast('还没有链接，先点「分享这棵树」。', '!'); return; }
        const ok = await copyText(url);
        showToast(ok ? '链接已复制，去粘贴给朋友。' : '复制失败了，长按链接手动复制。', ok ? '✦' : '!');
      });
    }

    const retake = $('#cardRetake');
    if (retake) {
      retake.addEventListener('click', () => {
        // 只是回到装饰界面继续调整；想再拍一次再点相机
        closeModal(cardModal);
        showToast('回到装饰界面，调整好再点右上角相机', '✦');
      });
    }
    // 桌面端快捷键：S 拍贺卡、Ctrl/Cmd+Z 撤销最后一件、R 复位视角
    document.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (modals.some((m) => !m.hidden)) return;
      const k = e.key.toLowerCase();
      if (k === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const cardBtn3 = $('#cardBtn');
        if (cardBtn3) cardBtn3.click();
      } else if (k === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        undoOrnament();
      } else if (k === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (window.tree3dMain && typeof window.tree3dMain.resetView === 'function') {
          window.tree3dMain.resetView();
          showToast('视角已复位。', '✦');
        }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = modals.filter((m) => !m.hidden);
      if (open.length) closeModal(open[open.length - 1]);
    });
    document.addEventListener('pointerdown', primeAudio, { once: true, capture: true });
    window.addEventListener('resize', () => { resizeSnow(); });
    if ('ResizeObserver' in window) new ResizeObserver(() => resizeSnow()).observe(stage);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(snowRaf); snowRaf = 0; }
      else if (!prefersReduced) startSnow();
    });
  }

  function updateSoundButton() {
    soundBtn.classList.toggle('is-muted', !state.sound);
    soundBtn.setAttribute('aria-pressed', String(state.sound));
    soundBtn.setAttribute('aria-label', state.sound ? '关闭音效' : '打开音效');
  }

  function watchDock() {
    const dock = $('#shelf');
    const set = () => document.documentElement.style.setProperty('--dock-h', `${Math.round(dock.getBoundingClientRect().height) + 24}px`);
    set();
    if ('ResizeObserver' in window) new ResizeObserver(set).observe(dock);
    else window.addEventListener('resize', set);
  }

  // -----------------------------------------------------------------
  // boot
  // -----------------------------------------------------------------

  function syncOrnamentAnchors() {
    const api = ornApi();
    if (!api) return;
    const byUid = new Map(api.list().map((o) => [o.uid, o]));
    state.ornaments = state.ornaments.map((o) => byUid.get(o.uid) || o);
    saveState();
  }

  function onOrnamentSceneChange(e) {
    const d = e.detail || {};
    if (d.removed) {
      if (restoring) return;
      const i = state.ornaments.findIndex((o) => o.uid === d.uid);
      if (i >= 0) {
        const [gone] = state.ornaments.splice(i, 1);
        saveState();
        sound.click();
        vibrate(5);
        showToast(`「${ORNAMENT_BY_ID[gone.id]?.name || '挂饰'}」取下来了。`);
      }
    } else if (d.moved) {
      syncOrnamentAnchors();
      sound.place();
      vibrate(4);
    }
    updateOrnamentCount();
  }

  function init() {
    renderTreeName();
    applyTheme();
    renderOrnamentPanel();
    renderThemePanel();
    renderActionPanel();
    renderFace();
    updateSoundButton();
    setTab(currentTab);
    initDockEvents();
    initFaceEvents();
    initIdentityEvents();
    initModalEvents();
    watchDock();
    startSnow();
    window.addEventListener('tree3d:ready', restoreOrnaments, { once: true });
    window.addEventListener('orn:changed', onOrnamentSceneChange);
    window.addEventListener('tree:interacted', fadeHintOnce, { once: true });
    if (window.tree3dOrnaments && window.tree3dOrnaments.ready) restoreOrnaments();
    applyInputHintText();
  // 说明弹窗里的作者链接
  (() => {
    const cfg = window.TREE_ME_CONFIG || {};
    const author = cfg.author || {};
    const tip = document.getElementById('edTipLink');
    const gh = document.getElementById('edGithubLink');
    const tipTop = document.getElementById('edTipLinkTop');
    const ghTop = document.getElementById('edGithubLinkTop');
    if (tip && author.tip) tip.href = author.tip;
    if (gh && author.github) gh.href = author.github;
    if (tipTop) {
      if (author.tip) tipTop.href = author.tip;
      else tipTop.hidden = true;
    }
    if (ghTop) {
      if (author.github) ghTop.href = author.github;
      else ghTop.hidden = true;
    }
    // 左上角「打赏作者」用的头像
    const av = document.getElementById('brandAuthorAvatar');
    if (av) {
      if (author.avatar) av.src = author.avatar;
      else av.hidden = true;
    }
  })();
  // 这两个都依赖 3D 模块的 API，等它 ready 之后再接
  const boot3dFeatures = () => {
    initShake();
    initRecenter();
    initMobileHint();
  };
  if (window.tree3dMain && window.tree3dMain.treeNdc) boot3dFeatures();
  else {
    window.addEventListener('tree3d:ready', boot3dFeatures, { once: true });
    setTimeout(boot3dFeatures, 6000);
  }
  maybeShowIntro();
    // 操作提示只在开头需要：8 秒后自动淡出，别让它一直挂在画面里
    setTimeout(fadeHintOnce, 8000);
    if (params.has('debug')) {
      window.__TREE_ME__ = {
        getState: () => JSON.parse(JSON.stringify(state)),
        setAction,
        getFace: () => state.faceData || '',
        addOrnament,
        undoOrnament,
        clearAllOrnaments,
        ornaments: () => (ornApi() ? ornApi().list() : []),
        ornInfo: () => (ornApi() ? ornApi().anchors() : null),
        share: () => shareCache,
        cardPhotoLen: () => (cardPhoto || '').length,
        ornDebug: () => ({
          saved: (state.ornaments || []).length,
          live: ornApi() && ornApi().ready ? ornApi().list().length : -1,
          lastShare: window.__lastShareOrn || null,
          sample: (state.ornaments || [])[0] || null,
        }),
        cardDebug: () => ({
          photoAction: cardPhotoAction,
          stateAction: state.action,
          photoLen: (cardPhoto || '').length,
          cardLen: (cardShot || '').length,
          reshoots: window.__reshootCount || 0,
        }),
      };
    }
  }

  init();
})();
