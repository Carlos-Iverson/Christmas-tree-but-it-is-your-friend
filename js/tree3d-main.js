import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MODEL_URL = './assets/xmastree.glb?v=45';
const SDF_URL = './assets/xmastree-sdf-bones.bin?v=3';
const EXTRA_ACTIONS_URL = './assets/xmastree-actions.glb?v=1';
const ACTION_NAMES = {
  idle: 'Idle',
  boxers: 'Boxers',
  gorilla: 'Gorilla',
  facepalm: 'Facepalm',
  armflex: 'ArmFlex',
  cancan: 'CanCan',
  sillydance: 'SillyDance',
  greeting: 'Greeting',
};
  // 所有动作都循环播放（扶额以前只播一次，播完会被自动切回待机）
  const ONE_SHOT = new Set();

// 有些内置片段的结尾是「静止 hold」（实测 Greeting 最后 0.5s 手完全不动、
// 中段也只有 0.002~0.01 的微动），循环起来看着像动作停掉了。
// 这里按实测把尾巴剪掉，让循环接得上。
const CLIP_TRIM = {
  Greeting: { from: 0, to: 4.45 },
};
// 人像类挂饰：挂上去要正面朝外，否则只能看到后脑勺
const FACE_OUT = new Set(['wangba', 'abei', 'dj', 'maoge', 'peargod']);
const canvas = document.getElementById('mainTree3d');
const loaderEl = document.getElementById('mainTreeLoader');
const wrap = document.getElementById('mainTree3dWrap');

if (canvas) init();

function init() {
  let renderer, scene, camera, controls, model, mixer, clips = {}, current = null;
  let loading = false, loaded = false, raf = 0;
  let faceMaterial = null;
  let faceMesh = null;
  let originalFaceMap = null;
  let faceTexture = null;
  let activeAction = 'idle';
  let elapsed = 0;

  // ---- ornament state -------------------------------------------------
  const ORN_MIN_Y = 0.18;
  const ORN_MAX = 24;
  const ROPE_SEGS = 3;             // 3 节柔性软绳 = 4 个绳节点 (p0..p3) + 1 个挂饰质心 (p4)
  const ROPE_RADIAL = 6;
  const MAX_TILT_SPAWN_COS = Math.cos((45 * Math.PI) / 180);
  const MAX_TILT_COLLIDE_COS = Math.cos((56 * Math.PI) / 180);
  const MIN_CLEARANCE = 0.80;      // 真净空：确保挂饰主体靠在树叶表面而非埋进树里
  const ANCHOR_PUSH_OUT = 0.018;   // 挂点沿命中面法线微推

  const TMP_V = new THREE.Vector3();
  const TMP_V2 = new THREE.Vector3();
  const TMP_V3 = new THREE.Vector3();
  const TMP_V4 = new THREE.Vector3();
  const TMP_TA = new THREE.Vector3();
  const TMP_TB = new THREE.Vector3();
  const TMP_TC = new THREE.Vector3();
  const TMP_BARY = new THREE.Vector3();
  const TMP_N = new THREE.Vector3();
  const TMP_HIT_N = new THREE.Vector3();
  const TMP_TAN = new THREE.Vector3();
  const TMP_BITAN = new THREE.Vector3();
  const TMP_UP = new THREE.Vector3(0, 1, 0);
  const TMP_UP2 = new THREE.Vector3();
  const TMP_ALT = new THREE.Vector3(1, 0, 0);
  const DOWN = new THREE.Vector3(0, -1, 0);
  const TMP_M4 = new THREE.Matrix4();
  const TMP_Q = new THREE.Quaternion();
  const TMP_Q2 = new THREE.Quaternion();
  const INV_M = new THREE.Matrix4();
  const NORM_M = new THREE.Matrix3();

  const boneMap = {};
  const treeMeshes = [];
  const ornProtos = new Map();     // id -> Promise<Object3D>
  const ornThumbCache = new Map(); // id -> dataURL
  const ornInstances = [];         // live ornaments
  let anchorPool = [];
  let treeBox = null;
  const ornRay = new THREE.Raycaster();

  const ARM_CAPSULE_DEFS = [
    { a: 'L_Upperarm', b: 'L_Forearm', r: 0.056 },
    { a: 'L_Forearm',  b: 'L_Hand',    r: 0.044 },
    { a: 'R_Upperarm', b: 'R_Forearm', r: 0.056 },
    { a: 'R_Forearm',  b: 'R_Hand',    r: 0.044 },
  ];
  const armCapsules = [];

  // 转台 + 挂饰交互状态
  let spin = 0;
  let spinVel = 0;
  let modelBaseSpin = 0;
  let pointerState = null;
  let dragOrn = null;
  const activePointers = new Set();
  const pickRay = new THREE.Raycaster();
  const pickNdc = new THREE.Vector2();
  // 画布屏幕矩形缓存：每次 pointermove 都调 getBoundingClientRect 会触发同步布局，
  // 这里在 resize / 每次手势开始时刷新一次即可（原实现引用了它但忘了声明）。
  let cachedRect = null;
  const refreshCanvasRect = () => { cachedRect = canvas.getBoundingClientRect(); };

  const clock = new THREE.Clock();
  const loader = new GLTFLoader();

  // 画面清晰度优先：手机也按 2× 渲染、保留 MSAA。
  // （曾经试过触屏关 MSAA + 降到 1.35×，实测既没解决卡顿又明显变糊，已撤回。）
  const COARSE = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints || 0) > 0;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  const MAX_DPR = 2;
  let curDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  let fpsAcc = 0;
  let fpsFrames = 0;
  let lastAdapt = 0;
  let perfEl = null;    // ?perf=1 诊断浮层
  let perfAcc = 0;
  let perfFrames = 0;
  let perfWorst = 0;
  let perfT0 = 0;
  let badWindows = 0;
  let goodWindows = 0;
  renderer.setPixelRatio(curDpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setClearColor(0x000000, 0);

  scene = new THREE.Scene();
  const envTex = buildProceduralEnv(renderer);
  scene.environment = envTex;

  camera = new THREE.PerspectiveCamera(28, 1, 0.01, 20);
  camera.position.set(0.56, 0.90, 1.84);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.47, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = true;
  // 右键拖 = 平移（看全貌），中键/滚轮 = 缩放；左键仍然拖树转台
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.enableRotate = false;
  controls.panSpeed = 1.5;
  if ('maxTargetRadius' in controls) controls.maxTargetRadius = 1.1;   // 别让平移把树推出画面
  // 双指 = 缩放 + 平移（手机上同样保留平移，用户要能自己挪画面看全貌）
  // 树被推歪时用「回到树前」按钮一键复位
  controls.minDistance = 1.08;
  controls.maxDistance = 4.2;   // 自动取景需要比初始更远，否则树顶会被切
  controls.minPolarAngle = 0.72;
  controls.maxPolarAngle = 2.08;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.7;

  const hemi = new THREE.HemisphereLight(0xfff7e8, 0x1d2e25, 2.75);
  scene.add(hemi);
  const amb = new THREE.AmbientLight(0xfff4e6, 0.32);
  scene.add(amb);
  const key = new THREE.DirectionalLight(0xfff1d4, 1.55);
  key.position.set(-1.4, 2.4, 3.0);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xcde7db, 1.4);
  fill.position.set(2.2, 1.2, 2.4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffd28a, 1.0);
  rim.position.set(0.4, 2.0, -2.4);
  scene.add(rim);

  const shadowTex = buildContactShadowTexture();
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 1.18),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.76, depthWrite: false })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.001;
  scene.add(disc);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.49, 0.512, 64),
    new THREE.MeshBasicMaterial({ color: 0xe2b86c, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.003;
  scene.add(ring);

  // 柔和暖金星芒落点预览（替代纯白硬圆点）
  const previewGroup = buildPlacementReticle();
  previewGroup.visible = false;
  scene.add(previewGroup);

  applyThemeLighting(window.__treeTheme || 'night');

  new ResizeObserver(resize).observe(wrap);
  resize();
  setupInteraction();
  animate();
  load();

  function buildProceduralEnv(r) {
    try {
      const pmrem = new THREE.PMREMGenerator(r);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x14261f);
      const addPanel = (color, intensity, pos, scale) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(scale[0], scale[1]),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
        );
        m.position.set(pos[0], pos[1], pos[2]);
        m.lookAt(0, 0, 0);
        envScene.add(m);
      };
      addPanel(0xfff1d0, 2.2, [-3, 4, 4], [5, 5]);
      addPanel(0xc8eadc, 1.4, [4, 2, 3], [5, 4]);
      addPanel(0xffd28a, 1.8, [0, 3, -5], [6, 3]);
      addPanel(0x284e3d, 0.8, [0, -4, 0], [8, 8]);
      const rt = pmrem.fromScene(envScene, 0.04);
      pmrem.dispose();
      return rt.texture;
    } catch (_) {
      return null;
    }
  }

  function buildContactShadowTexture() {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.06, S / 2, S / 2, S * 0.5);
    g.addColorStop(0, 'rgba(4, 16, 11, 0.72)');
    g.addColorStop(0.52, 'rgba(5, 18, 13, 0.34)');
    g.addColorStop(0.82, 'rgba(6, 20, 15, 0.07)');
    g.addColorStop(1, 'rgba(6, 20, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildPlacementReticle() {
    const group = new THREE.Group();
    // 极淡的暗色底晕，确保在浅色/画册背景上纯白圆点也清晰可见
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.0115, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0x091a14,
        transparent: true,
        opacity: 0.28,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    halo.renderOrder = 98;
    group.add(halo);

    // 紧贴树表面的纯白实心小圆点
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0085, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    dot.renderOrder = 99;
    group.add(dot);
    group.userData.target = new THREE.Vector3();
    group.userData.hasTarget = false;
    return group;
  }

  function buildTwineTexture() {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    // 暖米白底 + 复古圣诞浆果红斜纹，带轻微明暗过渡模拟棉绳立体感
    ctx.fillStyle = '#f6ebd4';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#b93632';
    ctx.lineWidth = 14;
    for (let i = -S; i < S * 2; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + S, S);
      ctx.stroke();
    }
    // 极淡的织物边缘微阴影，减少塑料感
    ctx.strokeStyle = 'rgba(85, 22, 18, 0.16)';
    ctx.lineWidth = 2;
    for (let i = -S; i < S * 2; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i + 7, 0);
      ctx.lineTo(i + 7 + S, S);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 3.2);
    tex.needsUpdate = true;
    return tex;
  }

  function applyThemeLighting(theme) {
    if (theme === 'room') {
      hemi.color.setHex(0xffe6c4);
      hemi.groundColor.setHex(0x3a2419);
      hemi.intensity = 2.6;
      key.color.setHex(0xffd79e);
      key.intensity = 1.65;
      fill.color.setHex(0xf3cba8);
      fill.intensity = 1.2;
      rim.color.setHex(0xffbe6b);
      rim.intensity = 1.1;
      ring.material.color.setHex(0xe2b36a);
      ring.material.opacity = 0.24;
      disc.material.opacity = 0.8;
    } else if (theme === 'paper') {
      hemi.color.setHex(0xfffdf6);
      hemi.groundColor.setHex(0xd8ccb4);
      hemi.intensity = 3.1;
      key.color.setHex(0xfff7e6);
      key.intensity = 1.35;
      fill.color.setHex(0xe8f0ea);
      fill.intensity = 1.35;
      rim.color.setHex(0xffe4b3);
      rim.intensity = 0.6;
      ring.material.color.setHex(0xb98235);
      ring.material.opacity = 0.24;
      disc.material.opacity = 0.38;
    } else {
      hemi.color.setHex(0xfff7e8);
      hemi.groundColor.setHex(0x173126);
      hemi.intensity = 2.75;
      key.color.setHex(0xfff1d4);
      key.intensity = 1.55;
      fill.color.setHex(0xbde3d6);
      fill.intensity = 1.4;
      rim.color.setHex(0xffd28a);
      rim.intensity = 1.0;
      ring.material.color.setHex(0xe2b86c);
      ring.material.opacity = 0.22;
      disc.material.opacity = 0.76;
    }
  }

  function applyDpr() {
    renderer.setPixelRatio(curDpr);
    const w = wrap.clientWidth || 1;
    const h = wrap.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    refreshCanvasRect();
  }

  function resize() {
    const w = wrap.clientWidth || 1;
    const h = wrap.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    refreshCanvasRect();
    frameModel();
  }

  // 背景视差的 CSS 变量：缓存元素 + 只在变化 >0.5px 时写，
  // 每帧写 style 会让整棵子树参与样式重算。
  let stageEl = null;
  let lastBgShift = 1e9;
  function updateBgShift(spinVal) {
    if (!stageEl) stageEl = document.getElementById('stage');
    if (!stageEl) return;
    const v = Math.sin(spinVal * 0.7) * 16;
    if (Math.abs(v - lastBgShift) < 0.5) return;
    lastBgShift = v;
    stageEl.style.setProperty('--bg-shift', `${v.toFixed(1)}px`);
  }

  /** 按指定分辨率渲染一帧并返回 PNG dataURL（给"贺卡"用） */
  function snapshot(width = 1400, height = 1000) {
    if (!renderer || !scene || !camera) return null;
    const prevRatio = renderer.getPixelRatio();
    const prevAspect = camera.aspect;
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    } catch (err) {
      console.warn('[snapshot] failed', err);
      return null;
    } finally {
      renderer.setPixelRatio(prevRatio);
      camera.aspect = prevAspect;
      camera.updateProjectionMatrix();
      resize();
    }
  }

  // 让整棵树（含树顶星星）在舞台上完整可见。
  // 相机距离写死会导致全屏布局下树顶被切（实测树顶投影 NDC 1.098 > 1），
  // 这里用"投影反馈"迭代：算真实包围盒在屏幕上的上下界，再缩放距离/平移目标点。
  // 让分享页能复刻「创建者当时看到的那个角度」
  function getView() {
    if (!camera || !controls) return null;
    const t = controls.target;
    return {
      azimuth: +controls.getAzimuthalAngle().toFixed(4),
      polar: +controls.getPolarAngle().toFixed(4),
      distance: +camera.position.distanceTo(t).toFixed(4),
      target: [+t.x.toFixed(3), +t.y.toFixed(3), +t.z.toFixed(3)],
      // 模型自身转角：单指转动的是树，不是相机，必须一起存
      spin: +spin.toFixed(4),
    };
  }

  function setView(v) {
    if (!v || !camera || !controls) return;
    if (![v.azimuth, v.polar, v.distance].every((n) => Number.isFinite(n))) return;
    const target = Array.isArray(v.target) && v.target.length === 3 && v.target.every(Number.isFinite)
      ? v.target : [controls.target.x, controls.target.y, controls.target.z];
    controls.target.set(target[0], target[1], target[2]);
    const polar = Math.max(0.15, Math.min(Math.PI - 0.15, v.polar));
    const dist = Math.max(0.8, Math.min(8, v.distance));
    const sinP = Math.sin(polar);
    camera.position.set(
      target[0] + dist * sinP * Math.sin(v.azimuth),
      target[1] + dist * Math.cos(polar),
      target[2] + dist * sinP * Math.cos(v.azimuth),
    );
    camera.lookAt(controls.target);
    controls.update();
    // 恢复模型转角（分享页要看到和作者同一面）
    if (Number.isFinite(v.spin)) {
      spin = v.spin;
      spinVel = 0;
      if (model) model.rotation.y = modelBaseSpin + spin;
      updateBgShift(spin);
    }
  }

  function getSpin() { return spin; }

  function setSpin(v) {
    if (!Number.isFinite(v)) return;
    spin = v;
    spinVel = 0;
    if (model) model.rotation.y = modelBaseSpin + spin;
    updateBgShift(spin);
  }

  // 树被转到/推离画面中心时，给一个「回到树前」的入口
  function treeNdc() {
    if (!model || !camera) return null;
    const box = new THREE.Box3().setFromObject(model);
    if (box.isEmpty()) return null;
    const c = box.getCenter(new THREE.Vector3());
    c.project(camera);
    return { x: +c.x.toFixed(3), y: +c.y.toFixed(3), z: +c.z.toFixed(3) };
  }

  function frameModel() {
    if (!model) return;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    if (!size.y) return;

    const corners = [];
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
      }
    }

    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0.3, 0.45, 1);
    dir.normalize();

    const TOP = 0.92;      // 顶部允许到达的 NDC
    // 底部边界按 dock 的实际高度算，别让树缩在一半
    const dockEl = document.getElementById('shelf');
    const dockH = dockEl ? dockEl.getBoundingClientRect().height : (window.__TREE_VIEW_DOCK || 0);
    const stageH = wrap.clientHeight || 1;
    const dockRatio = Math.min(0.5, dockH / stageH);
    const BOTTOM = -Math.max(0.30, 1 - dockRatio * 2);
    const wantSpan = TOP - BOTTOM;
    const wantMid = (TOP + BOTTOM) / 2;

    const project = () => {
      camera.updateMatrixWorld();
      let top = -2, bottom = 2;
      for (const c of corners) {
        const v = c.clone().project(camera);
        if (v.y > top) top = v.y;
        if (v.y < bottom) bottom = v.y;
      }
      return { top, bottom };
    };
    const place = (dist, shift) => {
      controls.target.set(center.x, center.y - shift, 0);
      camera.position.copy(controls.target).addScaledVector(dir, dist);
      camera.lookAt(controls.target);
    };

    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const tanH = Math.tan(vFov / 2);

    // 解析解：让 size.y 刚好占满 [BOTTOM, TOP] 这段 NDC
    let dist = THREE.MathUtils.clamp(
      size.y / (tanH * wantSpan),
      controls.minDistance, controls.maxDistance,
    );
    // 目标点下移，使模型中心落在 wantMid（NDC）
    let shift = wantMid * size.y / wantSpan;
    place(dist, shift);

    // 透视下边缘不是线性的，再做两轮只修距离的校正
    for (let k = 0; k < 4; k++) {
      const { top, bottom } = project();
      const span = top - bottom;
      if (span < 1e-4) break;
      const ratio = span / wantSpan;
      dist = THREE.MathUtils.clamp(dist * ratio, controls.minDistance, controls.maxDistance);
      place(dist, shift);
      if (Math.abs(ratio - 1) < 0.01) break;
    }
    controls.update();
    const dbg = project();
    window.__frameInfo = {
      top: +dbg.top.toFixed(3), bottom: +dbg.bottom.toFixed(3),
      span: +(dbg.top - dbg.bottom).toFixed(3), wantSpan: +wantSpan.toFixed(3),
      dist: +dist.toFixed(2),
    };
  }

  /**
   * 追加动作：单独一个 GLB（只含骨架 + 动画，没有网格），
   * 加载后把 clip 注册进同一个 mixer —— 骨骼名和主模型一致，直接能绑。
   */
  async function loadExtraActions() {
    if (!mixer) return;
    try {
      const gltf = await loader.loadAsync(EXTRA_ACTIONS_URL);
      let added = 0;
      for (const raw of gltf.animations || []) {
        if (clips[raw.name]) continue;      // 主模型已有的不重复注册
        let clip = raw;
        const trim = CLIP_TRIM[raw.name];
        if (trim && raw.duration > trim.to + 0.05) {
          // 注意：tracks[0] 往往是只有 2 帧的 BoneRoot，用它估 fps 会得到 0
          let keys = 0;
          for (const tr of raw.tracks) keys = Math.max(keys, tr.times.length);
          const fps = keys > 1 ? Math.max(1, Math.round((keys - 1) / raw.duration)) : 30;
          const start = Math.max(0, Math.round(trim.from * fps));
          const end = Math.min(keys - 1, Math.round(trim.to * fps));
          if (end > start + 1) {
            clip = THREE.AnimationUtils.subclip(raw, raw.name, start, end, fps);
            console.info('[actions] trim', raw.name, raw.duration.toFixed(2), '->', clip.duration.toFixed(2));
          }
        }
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        clips[clip.name] = action;
        added++;
      }
      window.__extraActions = added;
      window.dispatchEvent(new CustomEvent('tree:clips', { detail: { names: Object.keys(clips) } }));
      console.info('[actions] extra clips:', added);
      // 首帧时挂起的动作现在可以播了
      if (pendingAction) {
        const want = pendingAction;
        pendingAction = null;
        playAction(want, true);
      }
      if (!current) playAction('idle', true);
    } catch (err) {
      console.warn('[actions] extra load failed', err);
    }
  }

  function load() {
    if (loading || loaded) return;
    loading = true;
    loader.load(MODEL_URL, (gltf) => {
      model = gltf.scene;
      modelBaseSpin = model.rotation.y;
      scene.add(model);

      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= box.min.y;

      model.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          o.frustumCulled = false;
          o.castShadow = false;
          o.receiveShadow = false;
          treeMeshes.push(o);
        }
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        for (const m of mats) {
          if (m && m.name && m.name.startsWith('MAT_Face_Ball')) {
            faceMaterial = m;
            faceMesh = o;
            originalFaceMap = m.map;
            break;
          }
        }
      });

      const box2 = new THREE.Box3().setFromObject(model);
      controls.target.y = box2.min.y + (box2.max.y - box2.min.y) * 0.48;
      camera.position.set(0.56, controls.target.y + 0.40, 1.84);
      controls.update();

      mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations || []) {
        const action = mixer.clipAction(clip);
        clips[clip.name] = action;
        if (ONE_SHOT.has(clip.name)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
      }
      mixer.addEventListener('finished', (e) => {
        if (e.action === clips.Facepalm) {
          // 只把「画面」切回待机，绝不能动全局 state.action：
          // 否则在贺卡里选「扶额」后 3.5 秒，分享出去的动作会被悄悄改成待机。
          playAction('idle');
        }
      });

      // 骨骼表必须在 loaded=true 之前就填好：
      // 分享页拿到 api.ready 就立刻 add()，而 buildAnchorPool 要等 501KB 的 SDF 下完，
      // 中间这段空窗期 resolveAnchor 会因为 boneMap 为空返回 null，挂饰被静默丢弃。
      model.updateMatrixWorld(true);
      model.traverse((o) => { if (o.isBone) boneMap[o.name] = o; });

      applyFace(window.__treeFaceData || '');
      const qAct = new URLSearchParams(location.search).get('act');
      playAction(ACTION_NAMES[qAct] ? qAct : (window.__treeAction || activeAction), true);
      loaded = true;
      frameModel();
      loading = false;
      const fillDone = document.getElementById('loaderFill');
      if (fillDone) fillDone.style.width = '100%';
      loaderEl.hidden = true;
      // 只读页同样需要碰撞体：没有 SDF 时挂饰的软绳会甩进树里（穿模）
      loadSdfBands().then(() => {
        buildAnchorPool();
        window.__tree3dReady = true;   // 先置位再派发：避免监听方漏接后白等 9 秒
        window.dispatchEvent(new CustomEvent('tree3d:ready'));
      });
      // 只有用到第二套动作时才去拉 773KB 的 actions.glb
      if (!window.__TREE_SKIP_EXTRA) loadExtraActions();
      else window.__extraSkipped = true;
    }, (ev) => {
      const pct = ev.total
        ? Math.min(99, Math.round(ev.loaded / ev.total * 100))
        : Math.min(99, Math.round((ev.loaded || 0) / 2400000 * 100));
      const small = loaderEl.querySelector('small');
      if (small) {
        const mb = (n) => (n / 1048576).toFixed(1);
        small.textContent = ev.total
          ? `模型 ${mb(ev.loaded)} / ${mb(ev.total)} MB · ${pct}%`
          : `模型 ${mb(ev.loaded || 0)} MB`;
      }
      const fill = document.getElementById('loaderFill');
      if (fill) fill.style.width = `${pct}%`;
    }, (err) => {
      console.error('3D load failed', err);
      loading = false;
      loaderEl.innerHTML = '<b>3D 模型加载失败</b><small>检查 assets/xmastree.glb</small>';
    });
  }

  let pendingAction = null;   // 默认动作可能来自后加载的 xmastree-actions.glb

  function playAction(name, immediate = false) {
    if (!mixer) {
      activeAction = name;
      pendingAction = name;
      return;
    }
    const keyName = ACTION_NAMES[name] ? name : 'idle';
    const next = clips[ACTION_NAMES[keyName]];
    if (!next) {
      // 关键：Greeting / CanCan 这类动作在第二种 GLB 里，首帧时还不存在。
      // 以前这里直接 return，结果树停在绑定姿势（T-pose）。
      activeAction = keyName;
      pendingAction = keyName;
      return;
    }
    pendingAction = null;
    if (next === current && !immediate) return;
    if (current) current.fadeOut(immediate ? 0 : 0.18);
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.fadeIn(immediate ? 0 : 0.18);
    next.play();
    current = next;
    activeAction = keyName;
  }

  /**
   * 根部摇摆：这套 Mixamo 片段只有上半身在动（实测 Hip / BoneRoot 位移恒为 0），
   * 所以挂在树下半截的挂饰永远不会被带动。这里以"脚底为支点"给整棵树加一个
   * 很小的旋转摆动，让 Hip 也跟着动，下半部的挂饰才会有物理反应。
   */
  // window.TREE_SWAY.scale 可实时调：0 = 完全不加摇摆（穿透最干净），1 = 全身摇摆（下半部挂饰最活跃）
  const SWAY_BY_CLIP = { idle: 0, boxers: 0.5, gorilla: 0.6, headbang: 0.45, armflex: 0.3, facepalm: 0.35 };
  const SWAY_CFG = { scale: 1 };
  if (typeof window !== 'undefined') window.TREE_SWAY = SWAY_CFG;
  let swayPhase = 0;
  let swayAmp = 0.05;
  let swayBase = null;
  function applyRootSway(dt) {
    if (!model) return;
    if (!swayBase) swayBase = { x: model.position.x, y: model.position.y, z: model.position.z };
    const target = (SWAY_BY_CLIP[activeAction] !== undefined ? SWAY_BY_CLIP[activeAction] : 0.6) * SWAY_CFG.scale;
    swayAmp += (target - swayAmp) * Math.min(1, dt * 3.2);
    swayPhase += dt * (2.0 + swayAmp * 1.2);
    const a = swayAmp;
    if (a < 0.02) {
      model.position.x = swayBase.x;
      model.position.y = swayBase.y;
      model.position.z = swayBase.z;
      model.rotation.z = 0;
      model.rotation.x = 0;
      return;
    }
    // 平移才是让"树根也在动"的关键：纯旋转的支点在脚下，Hip 几乎不动（实测 0.0007）
    model.position.x = swayBase.x + Math.sin(swayPhase) * 0.022 * a;
    model.position.z = swayBase.z + Math.cos(swayPhase * 0.83) * 0.016 * a;
    // 垂直起伏：两倍频、幅度更小，像呼吸/踮脚，不会脱离地面阴影
    model.position.y = swayBase.y + (Math.sin(swayPhase * 2) * 0.0055 + 0.004) * a;
    model.rotation.z = Math.sin(swayPhase) * 0.016 * a;
    model.rotation.x = Math.cos(swayPhase * 0.77) * 0.010 * a;
  }

  function animate() {
    raf = requestAnimationFrame(animate);
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 1 / 20);
    // 不限制帧率：rAF 本身就跟屏幕刷新同步（60 / 90 / 120Hz 都跑满）。
    // 之前为了省 GPU 限到 62fps，在 90Hz 屏上会算成 45fps，反而更卡，已移除。
    elapsed += dt;
    if (mixer) mixer.update(dt);
    if (model) {
      if (Math.abs(spinVel) > 1e-4) {
        spin += spinVel * dt;
        spinVel *= Math.exp(-7 * dt);
        model.rotation.y = modelBaseSpin + spin;
        updateBgShift(spin);
      }
      applyRootSway(dt);
      if (ornInstances.length) updateOrnaments(dt);
      updateThrowing(dt);
    }
    if (previewGroup.visible && previewGroup.userData.hasTarget) {
      previewGroup.position.lerp(previewGroup.userData.target, 1 - Math.exp(-32 * dt));
    }
    controls.update();
    adaptQuality(dt);
    renderer.render(scene, camera);
    updatePerfOverlay(dt);
  }

  // ?perf=1 时在右上角显示实时帧率/帧耗时/像素比，方便在真机上确认卡在哪里
  function updatePerfOverlay(dt) {
    if (!perfEl) {
      if (new URLSearchParams(location.search).get('perf') !== '1') return;
      perfEl = document.createElement('div');
      perfEl.style.cssText = 'position:fixed;right:10px;top:96px;z-index:9999;padding:6px 9px;'
        + 'border-radius:9px;background:rgba(0,0,0,.62);color:#8ef;font:11px/1.5 ui-monospace,monospace;'
        + 'white-space:pre;pointer-events:none;letter-spacing:.02em';
      document.body.appendChild(perfEl);
    }
    // 用墙钟统计，不能用 dt 累加：限帧后 dt 只覆盖"渲染的那几帧"，
    // 会把 fps 算成 rAF 频率（曾经显示 238fps，纯属误导）。
    perfFrames++;
    const now = performance.now();
    if (!perfT0) { perfT0 = now; return; }
    const span = now - perfT0;
    if (span < 600) return;
    const fps = (perfFrames * 1000) / span;
    const ms = span / perfFrames;
    perfEl.textContent = `${fps.toFixed(0)} fps  ${ms.toFixed(1)} ms/frame\n`
      + `dpr ${curDpr.toFixed(2)}  orn ${ornInstances.length}\n`
      + `canvas ${renderer.domElement.width}x${renderer.domElement.height}`;
    perfFrames = 0;
    perfT0 = now;
  }

  // 自适应渲染分辨率：连续掉帧就降一档，长时间富余再升回去。
  // 手机 3× DPR 直接渲染非常吃填充率，这是最容易见效的一刀。
  function adaptQuality(dt) {
    fpsAcc += dt;
    fpsFrames++;
    const now = performance.now();
    if (now - lastAdapt < 1200) return;
    const avg = fpsAcc / Math.max(1, fpsFrames);
    fpsAcc = 0;
    fpsFrames = 0;
    lastAdapt = now;
    // 只在"持续"掉到 30fps 以下时才降，而且守 1.5× 的底线：
    // 之前阈值 26ms + 最低 1.0 太激进，结果画面糊了、卡也没解决。
    if (avg > 0.033) {
      badWindows++;
      goodWindows = 0;
    } else if (avg < 0.015) {
      goodWindows++;
      badWindows = 0;
    } else {
      badWindows = 0;
      goodWindows = 0;
    }
    if (badWindows >= 3 && curDpr > 1.5) {
      curDpr = Math.max(1.5, curDpr - 0.25);
      badWindows = 0;
      applyDpr();
    } else if (goodWindows >= 4 && curDpr < MAX_DPR) {
      curDpr = Math.min(MAX_DPR, curDpr + 0.25);
      goodWindows = 0;
      applyDpr();
    }
  }

  // ------------------------------------------------------------------ live face
  function applyFace(dataUrl) {
    if (!faceMaterial) return;
    if (!dataUrl) {
      faceMaterial.map = null;
      faceMaterial.color.set(0x6da55f);
      faceMaterial.transparent = false;
      faceMaterial.opacity = 1;
      faceMaterial.depthWrite = true;
      faceMaterial.depthTest = true;
      if (faceMesh) faceMesh.renderOrder = 0;
      faceMaterial.needsUpdate = true;
      return;
    }
    const img = new Image();
    img.onload = () => {
      const S = 768;
      const c = document.createElement('canvas');
      c.width = S;
      c.height = S;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, S, S);
      const margin = S * 0.045;
      const inner = S - margin * 2;
      const ratio = Math.max(inner / img.width, inner / img.height);
      const w = img.width * ratio;
      const h = img.height * ratio;
      ctx.drawImage(img, margin + (inner - w) / 2, margin + (inner - h) / 2, w, h);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.needsUpdate = true;
      if (faceTexture && faceTexture !== originalFaceMap) faceTexture.dispose();
      faceTexture = tex;
      faceMaterial.map = tex;
      faceMaterial.color.set(0xffffff);
      faceMaterial.alphaMap = null;
      faceMaterial.transparent = false;
      faceMaterial.alphaTest = 0;
      faceMaterial.opacity = 1;
      faceMaterial.depthTest = true;
      faceMaterial.depthWrite = true;
      faceMaterial.side = THREE.DoubleSide;
      if (faceMesh) faceMesh.renderOrder = 0;
      faceMaterial.needsUpdate = true;
    };
    img.src = dataUrl;
  }

  window.addEventListener('tree:face', (e) => applyFace(e.detail?.dataUrl || ''));
  window.addEventListener('tree:action', (e) => playAction(e.detail?.action || 'idle'));
  window.addEventListener('tree:theme', (e) => applyThemeLighting(e.detail?.theme || 'night'));

  // ------------------------------------------------------------------ soft red-white twine rope
  const ropeTex = buildTwineTexture();
  const ropeMat = new THREE.MeshBasicMaterial({
    map: ropeTex,
    side: THREE.DoubleSide,
  });

  function createRopeMesh() {
    const rings = ROPE_SEGS + 1;
    const cols = ROPE_RADIAL + 1; // 多 1 列无缝闭合 UV
    const positions = new Float32Array(rings * cols * 3);
    const uvs = new Float32Array(rings * cols * 2);
    const indices = [];
    for (let r = 0; r <= ROPE_SEGS; r++) {
      const v = r / ROPE_SEGS;
      for (let s = 0; s <= ROPE_RADIAL; s++) {
        const idx = (r * cols + s) * 2;
        uvs[idx] = s / ROPE_RADIAL;
        uvs[idx + 1] = v;
      }
    }
    for (let r = 0; r < ROPE_SEGS; r++) {
      const a0 = r * cols;
      const b0 = (r + 1) * cols;
      for (let s = 0; s < ROPE_RADIAL; s++) {
        indices.push(a0 + s, b0 + s, b0 + s + 1);
        indices.push(a0 + s, b0 + s + 1, a0 + s + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, ropeMat);
    mesh.frustumCulled = false;
    return mesh;
  }

  function updateRopeMesh(o) {
    const posAttr = o.rope.geometry.getAttribute('position');
    const arr = posAttr.array;
    const pts = o.pts;
    const cols = ROPE_RADIAL + 1;
    for (let r = 0; r <= ROPE_SEGS; r++) {
      const p = pts[r];
      if (r === 0) TMP_V4.subVectors(pts[1], pts[0]);
      else if (r === ROPE_SEGS) TMP_V4.subVectors(pts[ROPE_SEGS], pts[ROPE_SEGS - 1]);
      else TMP_V4.subVectors(pts[r + 1], pts[r - 1]);
      if (TMP_V4.lengthSq() < 1e-10) TMP_V4.set(0, -1, 0);
      else TMP_V4.normalize();

      const ref = Math.abs(TMP_V4.y) < 0.9 ? TMP_UP : TMP_ALT;
      TMP_TAN.crossVectors(TMP_V4, ref).normalize();
      TMP_BITAN.crossVectors(TMP_V4, TMP_TAN).normalize();

      const radius = 0.0031 - (r / ROPE_SEGS) * 0.0008;
      const base = r * cols * 3;
      for (let s = 0; s <= ROPE_RADIAL; s++) {
        const ang = (s / ROPE_RADIAL) * Math.PI * 2;
        const ca = Math.cos(ang) * radius;
        const sa = Math.sin(ang) * radius;
        const idx = base + s * 3;
        arr[idx]     = p.x + TMP_TAN.x * ca + TMP_BITAN.x * sa;
        arr[idx + 1] = p.y + TMP_TAN.y * ca + TMP_BITAN.y * sa;
        arr[idx + 2] = p.z + TMP_TAN.z * ca + TMP_BITAN.z * sa;
      }
    }
    posAttr.needsUpdate = true;
  }

  // ------------------------------------------------------------------ offscreen 3D icon renderer
  let thumbRenderer = null;
  let thumbScene = null;
  let thumbCamera = null;
  let thumbEnv = null;

  function ensureThumbStage() {
    if (thumbRenderer) return;
    const S = 224;
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(S, S, false);
    thumbRenderer.setPixelRatio(1);
    thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    thumbRenderer.toneMappingExposure = 1.24;
    thumbRenderer.setClearColor(0x000000, 0);

    thumbScene = new THREE.Scene();
    thumbEnv = buildProceduralEnv(thumbRenderer);
    thumbScene.environment = thumbEnv;
    thumbScene.add(new THREE.HemisphereLight(0xfff9ec, 0x264438, 1.8));
    const k = new THREE.DirectionalLight(0xfff4da, 2.4);
    k.position.set(-1.6, 2.5, 2.8);
    thumbScene.add(k);
    const f = new THREE.DirectionalLight(0xd4eee3, 1.15);
    f.position.set(2.4, 1.0, 2.0);
    thumbScene.add(f);
    const r = new THREE.DirectionalLight(0xffd796, 1.7);
    r.position.set(0.4, 2.2, -2.5);
    thumbScene.add(r);

    thumbCamera = new THREE.PerspectiveCamera(28, 1, 0.01, 10);
    thumbCamera.position.set(0.06, 0.08, 0.44);
    thumbCamera.lookAt(0, 0, 0);
  }

  async function renderOrnamentThumb(id) {
    if (ornThumbCache.has(id)) return ornThumbCache.get(id);
    try {
      const proto = await loadOrnProto(id);
      ensureThumbStage();
      const obj = proto.clone(true);
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 0.08;
      const scale = 0.165 / maxDim;

      const pivot = new THREE.Group();
      obj.position.set(-center.x, -center.y, -center.z);
      pivot.add(obj);
      pivot.scale.setScalar(scale);
      pivot.rotation.set(0.14, -0.34, 0.05);

      thumbScene.add(pivot);
      thumbRenderer.render(thumbScene, thumbCamera);
      const url = thumbRenderer.domElement.toDataURL('image/png');
      thumbScene.remove(pivot);
      ornThumbCache.set(id, url);
      return url;
    } catch (_) {
      return null;
    }
  }

  function disposeThumbStage() {
    if (!thumbRenderer) return;
    if (thumbEnv) { thumbEnv.dispose(); thumbEnv = null; }
    thumbRenderer.dispose();
    thumbRenderer = null;
    thumbScene = null;
    thumbCamera = null;
  }

  // ------------------------------------------------------------------ anchors
  function hitPointWithPush(hit, pushDist, rayDir) {
    const p = hit.point.clone();
    if (hit.face && hit.object && pushDist > 0) {
      NORM_M.getNormalMatrix(hit.object.matrixWorld);
      TMP_N.copy(hit.face.normal).applyMatrix3(NORM_M).normalize();
      if (TMP_N.dot(rayDir) > 0) TMP_N.negate();
      p.addScaledVector(TMP_N, pushDist);
    }
    return p;
  }

  function buildAnchorPool() {
    anchorPool = [];
    if (!model) return;
    model.updateMatrixWorld(true);   // 必须用这个：SkinnedMesh 在这里刷新 bindMatrixInverse
    model.traverse((o) => { if (o.isBone) boneMap[o.name] = o; });
    bindBands();
    bindArmCapsules();
    if (!boneMap.Spine01 && !boneMap.Hip && !boneMap.Spine02) return;

    const box = new THREE.Box3().setFromObject(model);
    treeBox = box.clone();
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.z) * 0.5;
    const targets = treeMeshes.filter((m) => m !== faceMesh);

    const heights = [0.28, 0.38, 0.48, 0.58, 0.68, 0.78];
    const around = 6;

    for (const hf of heights) {
      const y = box.min.y + size.y * hf;
      for (let i = 0; i < around; i++) {
        const a = (i / around) * Math.PI * 2 + hf * 2.3;
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const origin = new THREE.Vector3(center.x, y, center.z).addScaledVector(out, radius * 2.6);
        ornRay.set(origin, out.clone().negate());
        const hits = ornRay.intersectObjects(targets, false);
        if (!hits.length) continue;

        const p = hitPointWithPush(hits[0], ANCHOR_PUSH_OUT, ornRay.ray.direction);
        const t = (p.y - box.min.y) / (size.y || 1);
        if (t < ORN_MIN_Y) continue;

        const anchor = makeAnchorFromHit(hits[0], p, ornRay.ray.direction);
        if (!anchor || !anchor.bone) continue;
        anchor.used = false;
        anchorPool.push(anchor);
        if (anchorPool.length >= 30) break;
      }
      if (anchorPool.length >= 30) break;
    }

    for (let i = anchorPool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = anchorPool[i];
      anchorPool[i] = anchorPool[j];
      anchorPool[j] = tmp;
    }
  }

  // ---------------------------------------------------------------- colliders
  let bands = [];

  function loadSdfBands() {
    return fetch(SDF_URL, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        if (!buf || buf.byteLength < 10) return;
        const dv = new DataView(buf);
        const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
        if (magic !== 'TSB3') return;
        const REC = 40;
        const out = [];
        for (let i = 0; i < 3; i++) {
          const off = 4 + i * REC;
          let name = '';
          for (let k = 0; k < 16; k++) {
            const c = dv.getUint8(off + k);
            if (c) name += String.fromCharCode(c);
          }
          const n = dv.getInt32(off + 16, true);
          out.push({
            boneName: name,
            bone: null,
            inv: new THREE.Matrix4(),
            n,
            min: [dv.getFloat32(off + 20, true), dv.getFloat32(off + 24, true), dv.getFloat32(off + 28, true)],
            cell: dv.getFloat32(off + 32, true),
            maxDist: dv.getFloat32(off + 36, true),
            data: null,
          });
        }
        let cursor = 4 + 3 * REC;
        for (const b of out) {
          const len = b.n * b.n * b.n;
          if (cursor + len > buf.byteLength) return;
          b.data = new Int8Array(buf, cursor, len);
          cursor += len;
        }
        bands = out;
        bindBands();
      })
      .catch(() => {});
  }

  function bindBands() {
    for (const b of bands) {
      if (!b.bone && boneMap[b.boneName]) b.bone = boneMap[b.boneName];
    }
  }

  function bindArmCapsules() {
    armCapsules.length = 0;
    for (const def of ARM_CAPSULE_DEFS) {
      const ba = boneMap[def.a];
      const bb = boneMap[def.b];
      if (ba && bb) {
        armCapsules.push({
          ba, bb, r: def.r,
          ax: 0, ay: 0, az: 0,
          bx: 0, by: 0, bz: 0,
        });
      }
    }
  }

  function updateColliderMatrices() {
    for (const b of bands) {
      if (b.bone) b.inv.copy(b.bone.matrixWorld).invert();
    }
    for (const cap of armCapsules) {
      const ma = cap.ba.matrixWorld.elements;
      const mb = cap.bb.matrixWorld.elements;
      cap.ax = ma[12]; cap.ay = ma[13]; cap.az = ma[14];
      cap.bx = mb[12]; cap.by = mb[13]; cap.bz = mb[14];
    }
  }

  function bandSample(b, x, y, z) {
    const n = b.n;
    const gx = (x - b.min[0]) / b.cell - 0.5;
    const gy = (y - b.min[1]) / b.cell - 0.5;
    const gz = (z - b.min[2]) / b.cell - 0.5;
    if (gx < 0 || gy < 0 || gz < 0 || gx > n - 1.001 || gy > n - 1.001 || gz > n - 1.001) return b.maxDist;
    const x0 = gx | 0, y0 = gy | 0, z0 = gz | 0;
    const tx = gx - x0, ty = gy - y0, tz = gz - z0;
    const buf = b.data;
    const nn = n * n;
    const sc = b.maxDist / 127;
    const a000 = buf[x0 + y0 * n + z0 * nn] * sc;
    const a100 = buf[x0 + 1 + y0 * n + z0 * nn] * sc;
    const a010 = buf[x0 + (y0 + 1) * n + z0 * nn] * sc;
    const a110 = buf[x0 + 1 + (y0 + 1) * n + z0 * nn] * sc;
    const a001 = buf[x0 + y0 * n + (z0 + 1) * nn] * sc;
    const a101 = buf[x0 + 1 + y0 * n + (z0 + 1) * nn] * sc;
    const a011 = buf[x0 + (y0 + 1) * n + (z0 + 1) * nn] * sc;
    const a111 = buf[x0 + 1 + (y0 + 1) * n + (z0 + 1) * nn] * sc;
    const c00 = a000 * (1 - tx) + a100 * tx;
    const c10 = a010 * (1 - tx) + a110 * tx;
    const c01 = a001 * (1 - tx) + a101 * tx;
    const c11 = a011 * (1 - tx) + a111 * tx;
    const c0 = c00 * (1 - ty) + c10 * ty;
    const c1 = c01 * (1 - ty) + c11 * ty;
    return c0 * (1 - tz) + c1 * tz;
  }

  function queryCollider(worldPos, outGrad) {
    let bestS = 1e9;
    let bestBand = null;
    let bestLocalX = 0, bestLocalY = 0, bestLocalZ = 0;
    let bestCapNx = 0, bestCapNy = 0, bestCapNz = 0;
    let isCap = false;

    for (const b of bands) {
      if (!b.bone) continue;
      TMP_V3.copy(worldPos).applyMatrix4(b.inv);
      const s = bandSample(b, TMP_V3.x, TMP_V3.y, TMP_V3.z);
      if (s < bestS) {
        bestS = s;
        bestBand = b;
        bestLocalX = TMP_V3.x;
        bestLocalY = TMP_V3.y;
        bestLocalZ = TMP_V3.z;
        isCap = false;
      }
    }

    for (const cap of armCapsules) {
      const abx = cap.bx - cap.ax, aby = cap.by - cap.ay, abz = cap.bz - cap.az;
      const apx = worldPos.x - cap.ax, apy = worldPos.y - cap.ay, apz = worldPos.z - cap.az;
      const abLenSq = abx * abx + aby * aby + abz * abz;
      let t = abLenSq > 1e-10 ? (apx * abx + apy * aby + apz * abz) / abLenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cx = cap.ax + abx * t;
      const cy = cap.ay + aby * t;
      const cz = cap.az + abz * t;
      const rx = worldPos.x - cx, ry = worldPos.y - cy, rz = worldPos.z - cz;
      const dist = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const s = dist - cap.r;
      if (s < bestS) {
        bestS = s;
        isCap = true;
        if (dist > 1e-6) {
          bestCapNx = rx / dist;
          bestCapNy = ry / dist;
          bestCapNz = rz / dist;
        } else {
          bestCapNx = 0; bestCapNy = 1; bestCapNz = 0;
        }
      }
    }

    if (outGrad && (bestBand || isCap)) {
      if (isCap) {
        outGrad.set(bestCapNx, bestCapNy, bestCapNz);
      } else {
        const b = bestBand;
        const h = b.cell;
        const gx = bandSample(b, bestLocalX + h, bestLocalY, bestLocalZ) - bandSample(b, bestLocalX - h, bestLocalY, bestLocalZ);
        const gy = bandSample(b, bestLocalX, bestLocalY + h, bestLocalZ) - bandSample(b, bestLocalX, bestLocalY - h, bestLocalZ);
        const gz = bandSample(b, bestLocalX, bestLocalY, bestLocalZ + h) - bandSample(b, bestLocalX, bestLocalY, bestLocalZ - h);
        outGrad.set(gx, gy, gz);
        if (outGrad.lengthSq() > 1e-12) {
          outGrad.transformDirection(b.bone.matrixWorld).normalize();
        } else {
          outGrad.set(0, 0, 0);
        }
      }
    }

    return bestS;
  }

  // ------------------------------------------------------------------ chain & collision solver
  function solveDistancePair(a, b, targetDist, wA, wB) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const diff = (len - targetDist) / len;
    const wSum = wA + wB;
    if (wSum <= 0) return;
    const sA = diff * (wA / wSum);
    const sB = diff * (wB / wSum);
    a.x += dx * sA; a.y += dy * sA; a.z += dz * sA;
    b.x -= dx * sB; b.y -= dy * sB; b.z -= dz * sB;
  }

  function clampOrnBodyTilt(o) {
    const p3 = o.pts[3], p4 = o.pts[4];
    let rx = p4.x - p3.x, ry = p4.y - p3.y, rz = p4.z - p3.z;
    const minDY = -o.bodyArm * MAX_TILT_COLLIDE_COS;
    if (ry > minDY) {
      const wantH = Math.sqrt(Math.max(0, o.bodyArm * o.bodyArm - minDY * minDY));
      const hl = Math.hypot(rx, rz);
      if (hl > 1e-6) {
        const kk = wantH / hl;
        rx *= kk;
        rz *= kk;
      }
      p4.set(p3.x + rx, p3.y + minDY, p3.z + rz);
    }
  }

  function solveChainConstraints(o, iters) {
    const pts = o.pts;
    const seg = o.segLen;
    for (let k = 0; k < iters; k++) {
      solveDistancePair(pts[0], pts[1], seg, 0, 1);
      solveDistancePair(pts[1], pts[2], seg, 0.55, 0.45);
      solveDistancePair(pts[2], pts[3], seg, 0.65, 0.35);
      solveDistancePair(pts[3], pts[4], o.bodyArm, 0.22, 0.78);
      solveDistancePair(pts[2], pts[3], seg, 0.75, 0.25);
      solveDistancePair(pts[1], pts[2], seg, 0.70, 0.30);
      solveDistancePair(pts[0], pts[1], seg, 0, 1);
      solveDistancePair(pts[1], pts[2], seg, 0.5, 0.5);
      solveDistancePair(pts[2], pts[3], seg, 0.5, 0.5);
      clampOrnBodyTilt(o);
    }
  }

  function solveCollisions(o, iters, outNormal) {
    let hitAny = false;
    if (outNormal) outNormal.set(0, 0, 0);
    if (!bands.length && !armCapsules.length) return false;

    const pts = o.pts;
    const ropeClear = 0.004;

    for (let it = 0; it < iters; it++) {
      for (let i = 1; i <= ROPE_SEGS; i++) {
        const s = queryCollider(pts[i], TMP_N);
        if (s < ropeClear && TMP_N.lengthSq() > 0.5) {
          pts[i].addScaledVector(TMP_N, ropeClear - s);
          hitAny = true;
        }
      }

      TMP_V2.subVectors(pts[4], pts[3]);
      if (TMP_V2.lengthSq() < 1e-10) TMP_V2.set(0, -1, 0);
      else TMP_V2.normalize();

      let worstNeed = 0;
      let worstT = 0.55;
      let worstPtX = 0, worstPtY = 0, worstPtZ = 0;

      for (let si = 0; si < o.sampleOffsets.length; si++) {
        const off = o.sampleOffsets[si];
        const rad = o.sampleRadii[si];
        const px = pts[3].x + TMP_V2.x * off;
        const py = pts[3].y + TMP_V2.y * off;
        const pz = pts[3].z + TMP_V2.z * off;
        TMP_V4.set(px, py, pz);
        const s = queryCollider(TMP_V4, null);
        const need = rad * MIN_CLEARANCE - s;
        if (need > worstNeed) {
          worstNeed = need;
          worstT = Math.min(1, off / (o.bodyH || 0.08));
          worstPtX = px; worstPtY = py; worstPtZ = pz;
        }
      }

      if (worstNeed > 0) {
        TMP_V4.set(worstPtX, worstPtY, worstPtZ);
        queryCollider(TMP_V4, TMP_N);
        if (TMP_N.lengthSq() > 0.5) {
          hitAny = true;
          if (outNormal) outNormal.copy(TMP_N);
          const w4 = 0.35 + 0.65 * worstT;
          const w3 = 1 - w4 * 0.65;
          const push = Math.min(worstNeed, 0.035);
          pts[3].addScaledVector(TMP_N, push * w3);
          pts[4].addScaledVector(TMP_N, push * w4);
        }
      }

      solveChainConstraints(o, 2);
    }

    return hitAny;
  }

  function ornamentClearance(o) {
    if (!bands.length && !armCapsules.length) return null;
    TMP_V2.subVectors(o.pts[4], o.pts[3]);
    if (TMP_V2.lengthSq() < 1e-10) TMP_V2.set(0, -1, 0);
    else TMP_V2.normalize();

    let minClear = 1e9;
    for (let si = 0; si < o.sampleOffsets.length; si++) {
      const off = o.sampleOffsets[si];
      const rad = o.sampleRadii[si];
      TMP_V4.set(
        o.pts[3].x + TMP_V2.x * off,
        o.pts[3].y + TMP_V2.y * off,
        o.pts[3].z + TMP_V2.z * off,
      );
      const s = queryCollider(TMP_V4, null);
      const clear = s - rad * MIN_CLEARANCE;
      if (clear < minClear) minClear = clear;
    }
    return minClear;
  }

  // 点一下加挂饰时，优先选「朝向镜头」那一面的锚点，
  // 否则会挂到树背面，用户以为没挂上。
  function anchorFacesCamera(a) {
    if (!a || !camera || !model) return false;
    const w = evalAnchorWorld(a, TMP_V4);
    const axis = TMP_V3.set(0, w.y, 0);
    const radial = w.clone().sub(axis);
    const toCam = camera.position.clone().sub(axis);
    radial.y = 0;
    toCam.y = 0;
    if (radial.lengthSq() < 1e-8 || toCam.lengthSq() < 1e-8) return false;
    return radial.normalize().dot(toCam.normalize()) > 0.25;
  }

  function nextAnchor() {
    let fallback = null;
    for (const a of anchorPool) {
      if (a.used) continue;
      if (anchorFacesCamera(a)) { a.used = true; return a; }
      if (!fallback) fallback = a;
    }
    if (fallback) { fallback.used = true; return fallback; }
    const bones = Object.keys(boneMap);
    if (!bones.length) return null;
    const name = boneMap.Spine01 ? 'Spine01' : bones[0];
    return { name, bone: boneMap[name], local: new THREE.Vector3(0.18, 0.08, 0), used: true };
  }

  function resolveAnchor(preset) {
    if (!preset || !Array.isArray(preset.local)) return null;
    const bone = boneMap[preset.bone] || boneMap.Spine01;
    if (!bone) return null;
    // 注意：这里不能对 Hip 提前 return 改绑 Waist —— Waist 与 Hip 在同一刚性段
    // （实测位移 0.0170 vs 0.0171），改绑是空转，而且会短路下面的精确蒙皮绑定分支。
    const out = { name: bone.name, bone, local: new THREE.Vector3().fromArray(preset.local), used: true };
    if (Number.isInteger(preset.meshIdx) && treeMeshes[preset.meshIdx]
      && Array.isArray(preset.tri) && preset.tri.length === 3
      && Array.isArray(preset.bary) && preset.bary.length === 3) {
      out.mesh = treeMeshes[preset.meshIdx];
      out.meshIdx = preset.meshIdx;
      out.tri = preset.tri;
      out.bary = preset.bary;
      out.push = typeof preset.push === 'number' ? preset.push : ANCHOR_PUSH_OUT;
    }
    return out;
  }

  function loadOrnProto(id) {
    if (ornProtos.has(id)) return ornProtos.get(id);
    const fetchOnce = () => new Promise((res, rej) => {
      loader.load(`./assets/ornaments/ORN_${id}.glb`, (g) => res(g.scene), undefined, rej);
    });
    // 关键：恢复存档时如果某件 GLB 偶发加载失败（本地服务器抖动、缓存半包等），
    // 上层会把这件静默丢弃并立刻写回存档 —— 等于永久丢挂饰。
    // 这里失败自动重试一次，并且失败时不缓存 rejected promise。
    const p = fetchOnce().catch(() => {
      ornProtos.delete(id);
      return new Promise((res, rej) => setTimeout(() => {
        fetchOnce().then(res, rej);
      }, 320));
    });
    ornProtos.set(id, p);
    return p;
  }

  function makeOrnamentInstance(id, uid, root, anchor, aw, spawnInstant) {
    const ornBox = new THREE.Box3().setFromObject(root);
    const sz = ornBox.getSize(new THREE.Vector3());
    const drop = Math.max(sz.x, sz.y, sz.z) || 0.08;
    const ropeLen = 0.028 + drop * 0.52;
    const segLen = ropeLen / ROPE_SEGS;
    const ornRadius = Math.max(sz.x, sz.z) * 0.5;
    const bodyH = Math.max(0.03, -ornBox.min.y);
    const bodyArm = bodyH * 0.55;
    const sampleOffsets = [bodyH * 0.25, bodyH * 0.60, bodyH * 0.90];
    const sampleRadii = [ornRadius * 0.85, ornRadius, ornRadius * 0.85];

    const pts = [];
    for (let i = 0; i <= ROPE_SEGS; i++) {
      pts.push(new THREE.Vector3(aw.x, aw.y - segLen * i, aw.z));
    }
    pts.push(new THREE.Vector3(aw.x, aw.y - ropeLen - bodyArm, aw.z));
    const vels = Array.from({ length: ROPE_SEGS + 2 }, () => new THREE.Vector3());
    const oldPts = pts.map((p) => p.clone());

    const cand = {
      uid,
      id,
      root,
      rope: createRopeMesh(),
      anchor,
      ropeLen,
      segLen,
      bodyH,
      bodyArm,
      radius: ornRadius,
      sampleOffsets,
      sampleRadii,
      pts,
      oldPts,
      vels,
      pos: pts[3],
      renderPos: pts[3].clone(),
      renderDir: new THREE.Vector3(0, -1, 0),
      spin: Math.random() * Math.PI * 2,
      spinSpeed: 0.04 + Math.random() * 0.12,
      spawnT: spawnInstant ? 1 : 0,
    };
    solveChainConstraints(cand, 6);
    solveCollisions(cand, 10, null);
    cand.renderDir.subVectors(cand.pts[4], cand.pts[3]).normalize();
    return cand;
  }

  function mountOrnament(inst) {
    inst.renderPos.copy(inst.pts[3]);
    inst.root.position.copy(inst.renderPos);
    TMP_Q.setFromUnitVectors(DOWN, inst.renderDir);
    TMP_Q2.setFromAxisAngle(inst.renderDir, inst.spin);
    inst.root.quaternion.copy(TMP_Q2).multiply(TMP_Q);
    if (inst.spawnT < 1) inst.root.scale.setScalar(0.01);
    updateRopeMesh(inst);

    scene.add(inst.root);
    scene.add(inst.rope);
    ornInstances.push(inst);
    window.dispatchEvent(new CustomEvent('orn:changed', {
      detail: { count: ornInstances.length, uid: inst.uid, id: inst.id, added: true },
    }));
    return {
      uid: inst.uid,
      id: inst.id,
      anchor: serializeAnchor(inst.anchor),
    };
  }

  let anchorsReady = null;
  function waitAnchors(maxMs = 8000) {
    if (anchorPool.length) return Promise.resolve(true);
    if (!anchorsReady) {
      anchorsReady = new Promise((resolve) => {
        let done = false;
        const finish = () => { if (done) return; done = true; resolve(true); };
        window.addEventListener('tree3d:ready', finish, { once: true });
        setTimeout(finish, maxMs);
      });
    }
    return anchorsReady;
  }

  async function addOrnament(id, preset) {
    if (!loaded || !model) return null;
    // 随机位置需要锚点池；分享页带 preset 时不依赖它
    if (!preset) await waitAnchors();
    if (ornInstances.length >= ORN_MAX) return null;
    let proto;
    try {
      proto = await loadOrnProto(id);
    } catch (err) {
      console.warn('[ornament] load failed:', id, err);
      return null;
    }
    const uid = (preset && preset.uid) || `o_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    model.updateMatrixWorld(true);   // 必须用这个：SkinnedMesh 在这里刷新 bindMatrixInverse
    updateColliderMatrices();

    let inst = null;
    let bestFallback = null;
    let bestTiltCos = -2;
    const triedAnchors = [];

    for (let attempt = 0; attempt < 4; attempt++) {
      const anchor = preset ? resolveAnchor(preset.anchor) : nextAnchor();
      if (!anchor) break;
      triedAnchors.push(anchor);
      const aw = evalAnchorWorld(anchor, new THREE.Vector3());
      const cand = makeOrnamentInstance(id, uid, proto.clone(true), anchor, aw, Boolean(preset));

      const clr = ornamentClearance(cand);
      const tiltCos = -cand.renderDir.y;
      const clear = (clr === null || clr >= -0.004) && tiltCos >= MAX_TILT_SPAWN_COS;
      if (clear || preset) {
        inst = cand;
        break;
      }
      if (tiltCos > bestTiltCos) {
        bestTiltCos = tiltCos;
        bestFallback = cand;
      }
    }

    if (!inst) inst = bestFallback;

    for (const a of triedAnchors) {
      if (!inst || a !== inst.anchor) {
        if (anchorPool.includes(a)) a.used = false;
      }
    }
    if (!inst) return null;
    return mountOrnament(inst);
  }

  /** 按屏幕坐标在树表面精准放置一件挂饰 */
  async function placeOrnamentAt(id, clientX, clientY) {
    if (!loaded || !model) return null;
    if (ornInstances.length >= ORN_MAX) return null;
    const res = pickTreeHit({ clientX, clientY });
    if (!res) return null;
    const { hit, point } = res;

    model.updateMatrixWorld(true);   // 必须用这个：SkinnedMesh 在这里刷新 bindMatrixInverse
    const b = treeBox || new THREE.Box3().setFromObject(model);
    const minY = b.min.y + (b.max.y - b.min.y) * ORN_MIN_Y;
    if (point.y < minY) point.y = minY;

    // 在 await 之前就把三角形重心算完：否则异步加载那几毫秒里动画还在走，
    // getVertexPosition 取到的姿态和 hit 时的姿态不一致，重心会偏。
    // 人像类更"鼓"，额外往外推一点，脸才不会埋进树叶里。
    if (FACE_OUT.has(id)) {
      const rr = Math.hypot(point.x, point.z) || 1;
      point.x += (point.x / rr) * 0.028;
      point.z += (point.z / rr) * 0.028;
    }
    const anchor = makeAnchorFromHit(hit, point, pickRay.ray.direction);
    const uid = `o_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    let proto;
    try {
      proto = await loadOrnProto(id);
    } catch (err) {
      console.warn('[ornament] load failed:', id, err);
      return null;
    }

    updateColliderMatrices();
    const inst = makeOrnamentInstance(id, uid, proto.clone(true), anchor, point, false);
    return mountOrnament(inst);
  }

  function previewAt(clientX, clientY) {
    if (!loaded || !model) {
      previewGroup.visible = false;
      previewGroup.userData.hasTarget = false;
      return { hit: false };
    }
    setNdc({ clientX, clientY });
    pickRay.setFromCamera(pickNdc, camera);
    // 预览只走 SDF 步进；SDF 没命中才回退到精确网格射线（保证不会"点不中"）
    let surfPt = sdfSurfacePoint();
    if (!surfPt) {
      const res = pickTreeHit({ clientX, clientY });
      if (!res) {
        previewGroup.visible = false;
        previewGroup.userData.hasTarget = false;
        return { hit: false };
      }
      surfPt = hitPointWithPush(res.hit, 0.003, pickRay.ray.direction);
    } else {
      surfPt.addScaledVector(pickRay.ray.direction, -0.003);
    }
    if (!previewGroup.visible) {
      previewGroup.position.copy(surfPt);
    }
    previewGroup.userData.target.copy(surfPt);
    previewGroup.userData.hasTarget = true;
    previewGroup.visible = true;
    return { hit: true };
  }

  function clearPreview() {
    previewGroup.visible = false;
    previewGroup.userData.hasTarget = false;
  }

  function removeOrnament(uid) {
    const i = ornInstances.findIndex((o) => o.uid === uid);
    if (i < 0) return false;
    const inst = ornInstances[i];
    scene.remove(inst.root);
    scene.remove(inst.rope);
    inst.rope.geometry.dispose();
    if (inst.anchor && anchorPool.includes(inst.anchor)) inst.anchor.used = false;
    ornInstances.splice(i, 1);
    window.dispatchEvent(new CustomEvent('orn:changed', {
      detail: { count: ornInstances.length, uid, removed: true },
    }));
    return true;
  }

  // ---------------------------------------------------------------- 甩掉挂饰
  // 拖动挂饰到树外松手 = 用力甩出去：脱绳自由飞行 + 自转，落地后消失。
  const throwing = [];
  const THROW_G = 9.0;
  const TMP_QBASE = new THREE.Quaternion();

  function throwOrnament(inst, screenVx, screenVy) {
    const right = TMP_V.setFromMatrixColumn(camera.matrixWorld, 0).clone();
    const up = TMP_V2.setFromMatrixColumn(camera.matrixWorld, 1).clone();
    const dir = new THREE.Vector3()
      .addScaledVector(right, screenVx * 0.0016)
      .addScaledVector(up, -screenVy * 0.0016);
    dir.y += 0.30;                      // 稍微往斜上抛，看起来像"扔"而不是"掉"
    const speed = THREE.MathUtils.clamp(dir.length(), 0.7, 3.4);
    dir.normalize().multiplyScalar(speed);

    if (inst.anchor && anchorPool.includes(inst.anchor)) inst.anchor.used = false;
    scene.remove(inst.rope);
    inst.rope.geometry.dispose();

    throwing.push({
      root: inst.root,
      pos: inst.root.position.clone(),
      vel: dir,
      axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      spin: 0,
      spinVel: (Math.random() - 0.5) * 16,
      t: 0,
    });

    const i = ornInstances.indexOf(inst);
    if (i >= 0) ornInstances.splice(i, 1);
    window.dispatchEvent(new CustomEvent('orn:changed', {
      detail: { count: ornInstances.length, uid: inst.uid, id: inst.id, removed: true, thrown: true },
    }));
    return true;
  }

  function updateThrowing(dt) {
    if (!throwing.length) return;
    for (let i = throwing.length - 1; i >= 0; i--) {
      const it = throwing[i];
      it.t += dt;
      it.vel.y -= THROW_G * dt;
      it.pos.addScaledVector(it.vel, dt);
      it.spin += it.spinVel * dt;
      it.root.position.copy(it.pos);
      TMP_QBASE.setFromAxisAngle(it.axis, it.spin);
      it.root.quaternion.copy(TMP_QBASE);
      if (it.t > 1.6 || it.pos.y < -1.6) {
        scene.remove(it.root);
        throwing.splice(i, 1);
      }
    }
  }

  function clearOrnaments() {
    while (ornInstances.length) removeOrnament(ornInstances[ornInstances.length - 1].uid);
    for (const a of anchorPool) a.used = false;  }

  function ornWind(x, y, z) {
    for (const o of ornInstances) {
      for (let i = 1; i < o.vels.length; i++) {
        o.vels[i].x += x * 60;
        o.vels[i].y += y * 60;
        o.vels[i].z += z * 60;
      }
    }
  }

  let SUBSTEPS = 4;                       // 物理子步数：拖动时临时降到 2 省 CPU
  function setSubsteps(n) { SUBSTEPS = Math.max(1, Math.min(6, n | 0)); }

  function updateOrnaments(dt) {
    if (!ornInstances.length || !model) return;
    // 每帧都算：SDF 预览改掉之后预算充足，50Hz 降频在 120Hz 屏上反而看得出顿挫。
    const dtPhys = dt;
    model.updateMatrixWorld(true);   // 必须用这个：SkinnedMesh 在这里刷新 bindMatrixInverse
    updateColliderMatrices();
    const step = Math.min(Math.max(dtPhys, 1 / 240), 1 / 30);
    const subDt = step / SUBSTEPS;
    const g = -11.5;
    const subDamp = Math.exp(-1.15 * subDt);
    const maxSpeed = 2.4;

    // 预先同步锚点与缩放弹出动画
    for (const o of ornInstances) {
      if (dragOrn && dragOrn.inst === o) continue;
      // 注意：这里不能冻结物理 —— 冻结会让其余挂饰停在半空，松手时再一起跳回。
      if (o.spawnT < 1) {
        o.spawnT = Math.min(1, o.spawnT + step * 4.5);
        const t = o.spawnT;
        const sc = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.14 * (1 - t) - (1 - t) * (1 - t) : 1;
        o.root.scale.setScalar(Math.max(0.01, sc));
      }
      evalAnchorWorld(o.anchor, TMP_V);
      o.pts[0].copy(TMP_V);
    }

    // 4× 物理子步进：压平大重力下的约束拉扯震荡
    for (let sub = 0; sub < SUBSTEPS; sub++) {
      for (const o of ornInstances) {
        if (dragOrn && dragOrn.inst === o) continue;
        const pts = o.pts;
        const oldPts = o.oldPts;
        const vels = o.vels;

        for (let i = 1; i < pts.length; i++) {
          vels[i].y += g * subDt;
          vels[i].multiplyScalar(subDamp);
          oldPts[i].copy(pts[i]);
          pts[i].addScaledVector(vels[i], subDt);
        }

        // Split Impulse：纯绳链约束更新速度，碰撞位置修正不反灌进速度
        solveChainConstraints(o, 2);
        for (let i = 1; i < pts.length; i++) {
          vels[i].subVectors(pts[i], oldPts[i]).divideScalar(subDt);
        }

        const collided = solveCollisions(o, 2, TMP_HIT_N);

        if (collided && TMP_HIT_N.lengthSq() > 0.5) {
          for (let i = 1; i < pts.length; i++) {
            const vn = vels[i].dot(TMP_HIT_N);
            if (vn < 0) vels[i].addScaledVector(TMP_HIT_N, -vn);
            vels[i].multiplyScalar(0.92);
            if (vels[i].lengthSq() < 4e-4) vels[i].set(0, 0, 0);
          }
        }

        for (let i = 1; i < pts.length; i++) {
          if (vels[i].lengthSq() > maxSpeed * maxSpeed) {
            vels[i].setLength(maxSpeed);
          }
        }
      }

      // 挂饰之间的相互碰撞与动量传递
      resolveOrnamentPairs(maxSpeed);
    }

    // 统一更新所有挂饰的渲染姿态与软绳网格（含位置微颤死区 + 朝向低通滤波）
    const dirAlpha = 1 - Math.exp(-22 * step);
    const posAlpha = 1 - Math.exp(-36 * step);
    for (const o of ornInstances) {
      if (dragOrn && dragOrn.inst === o) continue;
      const pts = o.pts;
      TMP_V2.subVectors(pts[4], pts[3]);
      if (TMP_V2.lengthSq() < 1e-10) TMP_V2.set(0, -1, 0);
      else TMP_V2.normalize();

      const lowSpeed = o.vels[3].lengthSq() < 0.002 && o.vels[4].lengthSq() < 0.002;
      const posDeltaSq = o.renderPos.distanceToSquared(pts[3]);
      if (!(lowSpeed && posDeltaSq < 0.0008 * 0.0008)) {
        o.renderPos.lerp(pts[3], posAlpha);
      }

      if (!(lowSpeed && o.renderDir.distanceToSquared(TMP_V2) < 0.002 * 0.002)) {
        o.renderDir.lerp(TMP_V2, dirAlpha).normalize();
      }

      o.spin += o.spinSpeed * step;
      if (FACE_OUT.has(o.id)) {
        // 人像类挂饰：让模型正面（+Z）朝树外，而不是随机自转，
        // 否则挂上去只能看到后脑勺/侧脸。
        TMP_V3.set(o.renderPos.x, 0, o.renderPos.z);
        if (TMP_V3.lengthSq() < 1e-8) TMP_V3.set(0, 0, 1);
        TMP_V3.normalize();
        TMP_V4.copy(o.renderDir).negate();                      // 模型 +Y（竖直向上）
        TMP_UP2.copy(TMP_V3).addScaledVector(TMP_V4, -TMP_V3.dot(TMP_V4));
        if (TMP_UP2.lengthSq() < 1e-6) TMP_UP2.set(0, 0, 1);
        TMP_UP2.normalize();                                    // 模型 +Z（朝外）
        TMP_N.crossVectors(TMP_V4, TMP_UP2);                    // 模型 +X
        TMP_M4.makeBasis(TMP_N, TMP_V4, TMP_UP2);
        o.root.quaternion.setFromRotationMatrix(TMP_M4);
      } else {
        TMP_Q.setFromUnitVectors(DOWN, o.renderDir);
        TMP_Q2.setFromAxisAngle(o.renderDir, o.spin);
        o.root.quaternion.copy(TMP_Q2).multiply(TMP_Q);
      }
      o.root.position.copy(o.renderPos);

      updateRopeMesh(o);
    }
  }

  /** 挂饰之间两两球体碰撞：防互相穿模 + 弹性碰撞动量交换 */
  function resolveOrnamentPairs(maxSpeed) {
    const n = ornInstances.length;
    if (n < 2) return;
    const restitution = 0.45;
    for (let i = 0; i < n; i++) {
      const a = ornInstances[i];
      if (dragOrn && dragOrn.inst === a) continue;
      const rA = Math.max(a.radius * 0.95, 0.024);
      for (let j = i + 1; j < n; j++) {
        const b = ornInstances[j];
        if (dragOrn && dragOrn.inst === b) continue;
        const rB = Math.max(b.radius * 0.95, 0.024);
        const minDist = rA + rB;

        const dx = b.pts[4].x - a.pts[4].x;
        const dy = b.pts[4].y - a.pts[4].y;
        const dz = b.pts[4].z - a.pts[4].z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq) || 1e-5;
        const nx = dx / dist, ny = dy / dist, nz = dz / dist;
        const overlap = (minDist - dist) * 0.5;

        // 1. 对称位置分离（挂饰质心为主，挂环跟随一部分）
        a.pts[4].x -= nx * overlap;       a.pts[4].y -= ny * overlap;       a.pts[4].z -= nz * overlap;
        b.pts[4].x += nx * overlap;       b.pts[4].y += ny * overlap;       b.pts[4].z += nz * overlap;
        a.pts[3].x -= nx * overlap * 0.4; a.pts[3].y -= ny * overlap * 0.4; a.pts[3].z -= nz * overlap * 0.4;
        b.pts[3].x += nx * overlap * 0.4; b.pts[3].y += ny * overlap * 0.4; b.pts[3].z += nz * overlap * 0.4;

        solveChainConstraints(a, 1);
        solveChainConstraints(b, 1);

        // 2. 弹性碰撞动量交换（彼此撞击时自然弹开并带起轻微旋转）
        const rvx = b.vels[4].x - a.vels[4].x;
        const rvy = b.vels[4].y - a.vels[4].y;
        const rvz = b.vels[4].z - a.vels[4].z;
        const relVn = rvx * nx + rvy * ny + rvz * nz;
        if (relVn < 0) {
          const imp = -(1 + restitution) * relVn * 0.5;
          a.vels[4].x -= nx * imp;       a.vels[4].y -= ny * imp;       a.vels[4].z -= nz * imp;
          b.vels[4].x += nx * imp;       b.vels[4].y += ny * imp;       b.vels[4].z += nz * imp;
          a.vels[3].x -= nx * imp * 0.4; a.vels[3].y -= ny * imp * 0.4; a.vels[3].z -= nz * imp * 0.4;
          b.vels[3].x += nx * imp * 0.4; b.vels[3].y += ny * imp * 0.4; b.vels[3].z += nz * imp * 0.4;

          if (a.vels[4].lengthSq() > maxSpeed * maxSpeed) a.vels[4].setLength(maxSpeed);
          if (b.vels[4].lengthSq() > maxSpeed * maxSpeed) b.vels[4].setLength(maxSpeed);
        }
      }
    }
  }

  // ------------------------------------------------------------------ interaction
  function setNdc(e) {
    const r = (cachedRect && cachedRect.width > 0) ? cachedRect : canvas.getBoundingClientRect();
    pickNdc.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
  }

  function pickOrnament(e) {
    if (!ornInstances.length) return null;
    setNdc(e);
    pickRay.setFromCamera(pickNdc, camera);
    const hits = pickRay.intersectObjects(ornInstances.map((o) => o.root), true);
    if (!hits.length) return null;
    let node = hits[0].object;
    while (node) {
      const found = ornInstances.find((o) => o.root === node);
      if (found) return found;
      node = node.parent;
    }
    return null;
  }

  const IGNORED_ANCHOR_BONES = /Hip|BoneRoot|Armature|Toe|Foot|Eye|Facial|Thumb|Index|Mid|Ring|Pinky|Hand/i;

  function pickTreeHitAt(clientX, clientY) {
    if (!treeMeshes.length) return null;
    setNdc({ clientX, clientY });
    pickRay.setFromCamera(pickNdc, camera);
    const hits = pickRay.intersectObjects(treeMeshes.filter((m) => m !== faceMesh), false);
    if (!hits.length) return null;
    const hit = hits[0];
    const point = hitPointWithPush(hit, ANCHOR_PUSH_OUT, pickRay.ray.direction);
    return { hit, point };
  }

  function pickTreeHit(e) {
    return pickTreeHitAt(e.clientX, e.clientY);
  }

  // 拖拽时的"抬升"配置：白点(viewPreview)与拖影(ghost)在屏幕上的高度差。
  // 都由 app-main 按指针类型注入，保证「货架拖拽」和「树上重新挪位」用同一套手感。
  let dragLift = { mouse: { preview: 0, ghost: 62 }, touch: { preview: 40, ghost: 132 } };
  function setDragLift(cfg) {
    if (cfg && cfg.mouse && cfg.touch) dragLift = cfg;
  }
  function liftForPointer(pointerType) {
    return pointerType === 'mouse' ? dragLift.mouse : dragLift.touch;
  }
  // 把屏幕像素高度换算成世界坐标里的"相机上方"位移
  const TMP_LIFT = new THREE.Vector3();
  function screenUpWorld(px, at) {
    const dist = camera.position.distanceTo(at) || 1;
    const worldH = 2 * Math.tan((camera.fov * Math.PI) / 360) * dist;
    const perPx = worldH / (canvas.clientHeight || 1);
    return TMP_LIFT.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(perPx * px);
  }

  function pickTreePoint(e) {
    const res = pickTreeHit(e);
    return res ? res.point : null;
  }

  // ---------------------------------------------------------------- 快速表面查找
  // 拖动预览只需要"手指下方的树表面点"，不需要三角形和蒙皮重心。
  // 对 1.5 万面的 SkinnedMesh 做 intersectObjects 单次要 20~30ms（实测），
  // 改成对已有的碰撞 SDF 做球体步进（sphere tracing），单次 <0.05ms。
  const SDF_ENTRY = new THREE.Vector3();
  const SDF_PROBE = new THREE.Vector3();
  function sdfSurfacePoint() {
    if (!treeBox || !bands.length) return null;
    const ray = pickRay.ray;
    if (!ray.intersectBox(treeBox, SDF_ENTRY)) return null;
    let t = ray.origin.distanceTo(SDF_ENTRY);
    const tEnd = t + (treeBox.max.y - treeBox.min.y) + 0.6;
    for (let i = 0; i < 48; i++) {
      SDF_PROBE.copy(ray.origin).addScaledVector(ray.direction, t);
      const s = queryCollider(SDF_PROBE, null);
      if (!Number.isFinite(s)) break;
      if (s < 0.006) return SDF_PROBE.clone();
      // 带状体积不是严格 SDF，步长乘 0.9 保守一些，避免穿过薄层
      t += Math.max(s * 0.9, 0.0035);
      if (t > tEnd) break;
    }
    return null;
  }

  function boneForHeight(worldY) {
    const b = treeBox || new THREE.Box3().setFromObject(model);
    const t = (worldY - b.min.y) / (b.max.y - b.min.y || 1);
    let bone = boneMap.Spine01 || boneMap.Waist || boneMap.Spine02;
    if (t < 0.38 && boneMap.Waist) bone = boneMap.Waist;
    else if (t >= 0.38 && t < 0.62 && boneMap.Spine01) bone = boneMap.Spine01;
    else if (boneMap.Spine02) bone = boneMap.Spine02;
    return { bone, t };
  }

  /** 从命中的 SkinnedMesh 三角形读取真实蒙皮权重，绑定到该处实际随舞蹈运动的骨骼 */
  function boneForHit(hit, fallbackY) {
    const obj = hit && hit.object;
    const face = hit && hit.face;
    if (obj && obj.isSkinnedMesh && obj.skeleton && face && obj.geometry) {
      const si = obj.geometry.attributes.skinIndex;
      const sw = obj.geometry.attributes.skinWeight;
      const bones = obj.skeleton.bones;
      if (si && sw && bones && bones.length) {
        const totals = new Map();
        const verts = [face.a, face.b, face.c];
        for (const vi of verts) {
          for (let k = 0; k < 4; k++) {
            const w = sw.getComponent(vi, k);
            if (w <= 0.05) continue;
            const b = bones[si.getComponent(vi, k)];
            if (!b || IGNORED_ANCHOR_BONES.test(b.name)) continue;
            totals.set(b, (totals.get(b) || 0) + w);
          }
        }
        let bestBone = null;
        let bestW = 0;
        for (const [b, w] of totals) {
          if (w > bestW) { bestW = w; bestBone = b; }
        }
        if (bestBone) return bestBone;
      }
    }
    return boneForHeight(fallbackY).bone;
  }

  /**
   * 精确蒙皮三角形重心绑定（解决屁股后方等 4 骨骼混合权重区域单骨绑定脱节问题）。
   * 同时保留 bone/local 字段以兼容旧存档校验。
   */
  function makeAnchorFromHit(hit, pushedPoint, rayDir) {
    const bone = boneForHit(hit, pushedPoint.y);
    const local = pushedPoint.clone().applyMatrix4(INV_M.copy(bone.matrixWorld).invert());
    const anchor = { name: bone.name, bone, local, used: true };

    const obj = hit && hit.object;
    const face = hit && hit.face;
    const meshIdx = obj ? treeMeshes.indexOf(obj) : -1;
    if (obj && face && meshIdx >= 0 && typeof obj.getVertexPosition === 'function') {
      obj.getVertexPosition(face.a, TMP_TA).applyMatrix4(obj.matrixWorld);
      obj.getVertexPosition(face.b, TMP_TB).applyMatrix4(obj.matrixWorld);
      obj.getVertexPosition(face.c, TMP_TC).applyMatrix4(obj.matrixWorld);
      THREE.Triangle.getBarycoord(hit.point, TMP_TA, TMP_TB, TMP_TC, TMP_BARY);
      if (Number.isFinite(TMP_BARY.x) && Number.isFinite(TMP_BARY.y) && Number.isFinite(TMP_BARY.z)) {
        // 判断几何面法线朝向，确保外推始终指向树体外侧
        TMP_V3.subVectors(TMP_TB, TMP_TA);
        TMP_V4.subVectors(TMP_TC, TMP_TA);
        TMP_N.crossVectors(TMP_V3, TMP_V4);
        const sign = rayDir && TMP_N.dot(rayDir) > 0 ? -1 : 1;
        anchor.mesh = obj;
        anchor.meshIdx = meshIdx;
        anchor.tri = [face.a, face.b, face.c];
        anchor.bary = [TMP_BARY.x, TMP_BARY.y, TMP_BARY.z];
        anchor.push = sign * ANCHOR_PUSH_OUT;
      }
    }
    return anchor;
  }

  /** 实时计算锚点世界坐标：优先用 4 骨骼精确蒙皮三角形重心，兼容旧单骨存档 */
  function evalAnchorWorld(anchor, out) {
    if (anchor.mesh && anchor.tri && anchor.bary) {
      const m = anchor.mesh;
      const [ia, ib, ic] = anchor.tri;
      const [u, v, w] = anchor.bary;
      m.getVertexPosition(ia, TMP_TA).applyMatrix4(m.matrixWorld);
      m.getVertexPosition(ib, TMP_TB).applyMatrix4(m.matrixWorld);
      m.getVertexPosition(ic, TMP_TC).applyMatrix4(m.matrixWorld);
      out.set(
        TMP_TA.x * u + TMP_TB.x * v + TMP_TC.x * w,
        TMP_TA.y * u + TMP_TB.y * v + TMP_TC.y * w,
        TMP_TA.z * u + TMP_TB.z * v + TMP_TC.z * w,
      );
      if (anchor.push) {
        TMP_TB.sub(TMP_TA);
        TMP_TC.sub(TMP_TA);
        TMP_N.crossVectors(TMP_TB, TMP_TC);
        if (TMP_N.lengthSq() > 1e-12) {
          TMP_N.normalize();
          out.addScaledVector(TMP_N, anchor.push);
        }
      }
      return out;
    }
    return out.copy(anchor.local).applyMatrix4(anchor.bone.matrixWorld);
  }

  function serializeAnchor(anchor) {
    const out = {
      bone: anchor.name,
      local: [anchor.local.x, anchor.local.y, anchor.local.z],
    };
    if (Number.isInteger(anchor.meshIdx) && anchor.tri && anchor.bary) {
      out.meshIdx = anchor.meshIdx;
      out.tri = anchor.tri;
      out.bary = anchor.bary;
      out.push = anchor.push || 0;
    }
    return out;
  }

  function rehangOrnament(inst, target) {
    const point = target.point || target;
    const hit = target.hit || null;
    model.updateMatrixWorld(true);   // 必须用这个：SkinnedMesh 在这里刷新 bindMatrixInverse
    const b = treeBox || new THREE.Box3().setFromObject(model);
    const minY = b.min.y + (b.max.y - b.min.y) * ORN_MIN_Y;
    const clamped = point.clone();
    if (clamped.y < minY) clamped.y = minY;

    if (inst.anchor && anchorPool.includes(inst.anchor)) inst.anchor.used = false;
    inst.anchor = makeAnchorFromHit(hit, clamped, pickRay.ray.direction);

    for (let i = 0; i <= ROPE_SEGS; i++) {
      inst.pts[i].set(clamped.x, clamped.y - inst.segLen * i, clamped.z);
    }
    inst.pts[4].set(clamped.x, clamped.y - inst.ropeLen - inst.bodyArm, clamped.z);
    for (const v of inst.vels) v.set(0, 0, 0);

    updateColliderMatrices();
    solveChainConstraints(inst, 6);
    solveCollisions(inst, 10, null);
    inst.renderDir.subVectors(inst.pts[4], inst.pts[3]).normalize();
    inst.renderPos.copy(inst.pts[3]);
    inst.root.position.copy(inst.renderPos);
    TMP_Q.setFromUnitVectors(DOWN, inst.renderDir);
    TMP_Q2.setFromAxisAngle(inst.renderDir, inst.spin);
    inst.root.quaternion.copy(TMP_Q2).multiply(TMP_Q);
    updateRopeMesh(inst);

    window.dispatchEvent(new CustomEvent('orn:changed', {
      detail: { count: ornInstances.length, uid: inst.uid, id: inst.id, moved: true },
    }));
  }

  function setupInteraction() {
    // 双击回到标准取景（看不全貌时一键复位）
    canvas.addEventListener('dblclick', (e) => {
      e.preventDefault();
      frameModel();
    });
    canvas.addEventListener('pointerdown', (e) => {
      // 右键 / 中键交给 OrbitControls 做平移和缩放，这里只管左键转台
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      refreshCanvasRect();
      activePointers.add(e.pointerId);
      if (activePointers.size > 1 || !e.isPrimary) {
        pointerState = null;
        dragOrn = null;
        clearPreview();
        return;
      }
      pointerState = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, mode: 'idle', lastT: 0 };
      if (!model) return;
      // 只读分享页：只允许转视角/缩放，不拾取挂饰
      if (window.__TREE_READONLY) {
        pointerState.mode = 'spin';
        canvas.style.cursor = 'grabbing';
        return;
      }
      const inst = pickOrnament(e);
      if (inst) {
        dragOrn = { inst, moved: false, target: null, velX: 0, velY: 0, lastT: 0, lastX: e.clientX, lastY: e.clientY, startX: e.clientX, startY: e.clientY };
        setSubsteps(1);
        pointerState.mode = 'ornament';
        canvas.style.cursor = 'grabbing';
      } else {
        pointerState.mode = 'spin';
        canvas.style.cursor = 'grabbing';
      }
    }, { passive: true });

    canvas.addEventListener('pointermove', (e) => {
      if (!pointerState || e.pointerId !== pointerState.id || activePointers.size > 1) return;
      if (!pointerState.moved
        && Math.abs(e.clientX - pointerState.x) + Math.abs(e.clientY - pointerState.y) > 6) {
        pointerState.moved = true;
      }

      if (pointerState.mode === 'ornament' && dragOrn) {
        const now = performance.now();
        // 记录指针速度（甩出去的方向和力度），这个不能被下面的节流跳过
        const dtv = Math.max(1, now - (dragOrn.lastT || now));
        if (dragOrn.lastT) {
          dragOrn.velX = (e.clientX - dragOrn.lastX) / dtv * 1000;
          dragOrn.velY = (e.clientY - dragOrn.lastY) / dtv * 1000;
        }
        dragOrn.lastT = now;
        dragOrn.lastX = e.clientX;
        dragOrn.lastY = e.clientY;
        // 只要指针真的移动过就算"拖动"，否则拖出树外会被当成轻点
        if (pointerState.moved) dragOrn.moved = true;
        // SDF 步进很便宜（<0.05ms），不需要节流，只过滤亚像素抖动
        if (dragOrn.pickX != null
          && Math.abs(e.clientX - dragOrn.pickX) + Math.abs(e.clientY - dragOrn.pickY) < 1) return;
        dragOrn.pickX = e.clientX;
        dragOrn.pickY = e.clientY;
        // 拖动中只需要表面点：走 SDF 步进（<0.05ms），松手时才做一次精确网格射线。
        // 统一手感：白点 = 落点（指针上方 preview px），挂饰本体浮在指针上方 ghost px。
        const lift = liftForPointer(e.pointerType);
        setNdc({ clientX: e.clientX, clientY: e.clientY - lift.preview });
        pickRay.setFromCamera(pickNdc, camera);
        const p = sdfSurfacePoint();
        if (p) {
          const surfPt = p.clone().addScaledVector(pickRay.ray.direction, -0.003);
          const up = screenUpWorld(lift.ghost - lift.preview, p).clone();
          dragOrn.inst.pts[3].copy(p).add(up);
          for (const v of dragOrn.inst.vels) v.set(0, 0, 0);
          dragOrn.inst.root.position.copy(p).add(up);
          dragOrn.inst.rope.visible = false;
          dragOrn.target = { point: p, hit: null };
          dragOrn.moved = true;
          if (!previewGroup.visible) previewGroup.position.copy(surfPt);
          previewGroup.userData.target.copy(surfPt);
          previewGroup.userData.hasTarget = true;
          previewGroup.visible = true;
        } else {
          // 指针离开树体：清掉上次的落点，松手时才会走"甩掉"分支
          dragOrn.target = null;
          clearPreview();
        }
        return;
      }

      if (pointerState.mode === 'spin' && model) {
        const stepX = e.clientX - pointerState.x;
        pointerState.x = e.clientX;
        pointerState.y = e.clientY;
        spin += stepX * 0.006;
        const now = performance.now();
        if (pointerState.lastT) {
          const dt = Math.max(0.008, (now - pointerState.lastT) / 1000);
          spinVel = THREE.MathUtils.clamp((stepX * 0.006) / dt, -6, 6);
        }
        pointerState.lastT = now;
        model.rotation.y = modelBaseSpin + spin;
        updateBgShift(spin);
        window.dispatchEvent(new CustomEvent('tree:interacted'));
      }
    }, { passive: true });

    const end = (e) => {
      activePointers.delete(e.pointerId);
      if (!pointerState || e.pointerId !== pointerState.id) return;
      if (pointerState.mode === 'ornament' && dragOrn) {
        clearPreview();
        const inst = dragOrn.inst;
        inst.rope.visible = true;
        if (!dragOrn.moved) {
          // 只是点了一下：放回去，不再"点一下就删"（改成甩掉）
          rehangOrnament(inst, inst.anchor.local.clone().applyMatrix4(inst.anchor.bone.matrixWorld));
        } else if (dragOrn.target) {
          // 松手这一帧才做精确网格射线（单次 ~25ms 可接受），拿到蒙皮三角形重心。
          // 注意要用「白点」的坐标（手指上方 preview px），否则会挂到手指位置而不是白点处。
          const liftEnd = liftForPointer(e.pointerType);
          const precise = pickTreeHitAt(e.clientX, e.clientY - liftEnd.preview);
          rehangOrnament(inst, precise || dragOrn.target);
        } else {
          // 拖到树外松手 = 甩掉。松手瞬间按最终坐标重新判定一次，
          // 避免拖动节流把最后一帧的落点丢掉。
          const liftEnd = liftForPointer(e.pointerType);
          const res = pickTreeHitAt(e.clientX, e.clientY - liftEnd.preview);
          const travelled = Math.hypot(e.clientX - (dragOrn.startX || e.clientX), e.clientY - (dragOrn.startY || e.clientY));
          if (res) {
            rehangOrnament(inst, res.point);
          } else if (travelled < 34) {
            // 手抖的轻点：没真的拖出去，放回原处，别当成"甩掉"
            rehangOrnament(inst, inst.anchor.local.clone().applyMatrix4(inst.anchor.bone.matrixWorld));
          } else {
            const vx = dragOrn.velX || 0;
            const vy = dragOrn.velY || 0;
            throwOrnament(inst, vx, vy);
          }
        }
        dragOrn = null;
        setSubsteps(4);
      }
      pointerState = null;
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    window.__previewGroup = previewGroup;
    window.__dragState = () => (dragOrn ? { id: dragOrn.inst.id, moved: dragOrn.moved, hasTarget: !!dragOrn.target, velX: Math.round(dragOrn.velX || 0) } : null);
    window.__ornPick = (clientX, clientY) => {
      const hit = pickOrnament({ clientX, clientY });
      return hit ? { uid: hit.uid, id: hit.id } : null;
    };
  }

  window.tree3dMain = {
    resetView: frameModel,
    getView,
    treeNdc,
    setView,
    getSpin,
    setSpin,
    playAction,
    setSubsteps,
    setDragLift,
    snapshot,
    applyFace,
    applyThemeLighting,
    get clips() { return clips; },
    get currentAction() { return current; },
    get mixer() { return mixer; },
    get faceMaterial() { return faceMaterial; },
    get model() { return model; },
    get camera() { return camera; },
    get controls() { return controls; },
  };

  window.tree3dOrnaments = {
    get ready() { return loaded; },
    get max() { return ORN_MAX; },
    get count() { return ornInstances.length; },
    add: addOrnament,
    placeAt: placeOrnamentAt,
    previewAt,
    clearPreview,
    previewOn: () => previewGroup.visible,
    renderThumb: renderOrnamentThumb,
    disposeThumbs: disposeThumbStage,
    remove: removeOrnament,
    clear: clearOrnaments,
    wind: ornWind,
    list: () => ornInstances.map((o) => ({
      uid: o.uid,
      id: o.id,
      anchor: serializeAnchor(o.anchor),
    })),
    anchors: () => ({
      pooled: anchorPool.length,
      free: anchorPool.filter((a) => !a.used).length,
      bones: Object.keys(boneMap),
    }),
    penetration: () => ornInstances.map((o) => {
      const s = ornamentClearance(o);
      return { id: o.id, s: s === null ? null : +s.toFixed(4) };
    }),
    hasColliders: () => bands.length > 0,
    armCapsuleCount: () => armCapsules.length,
    _instances: ornInstances,
  };
}
