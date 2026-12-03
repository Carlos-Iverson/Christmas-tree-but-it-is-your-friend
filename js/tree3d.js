import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MODEL_URL = './assets/xmastree.glb?v=3';
const ACTIONS = ['idle', 'wave', 'dance', 'sneeze'];
const $ = (s, root = document) => root.querySelector(s);

const modal = $('#tree3dModal');
const openBtn = $('#tree3dBtn');
const openToolBtn = $('#tree3dToolBtn');
const canvas = $('#tree3dCanvas');
const statusEl = $('#tree3dStatus');
const loaderEl = $('#tree3dLoader');
const actionBtns = Array.from(document.querySelectorAll('[data-3d-action]'));

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let model = null;
let motionRoot = null;
let mixer = null;
let loading = false;
let loaded = false;
let running = false;
let last = 0;
let action = 'idle';
let actionStarted = 0;
let clock = 0;
let raf = 0;
let current = {};
let rest = {};
let bones = {};
let ground = null;

const qTmp = new THREE.Quaternion();
const eTmp = new THREE.Euler();

function setStatus(text, live = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('is-live', live);
}

function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  camera.position.set(0.62, 0.92, 1.95);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.47, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.minDistance = 1.15;
  controls.maxDistance = 3.2;
  controls.minPolarAngle = 0.75;
  controls.maxPolarAngle = 2.05;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.7;

  scene.add(new THREE.HemisphereLight(0xfff1d4, 0x16251d, 2.1));
  const key = new THREE.DirectionalLight(0xffedc5, 3.4);
  key.position.set(-2.2, 3.2, 2.6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xbfe5d5, 1.5);
  fill.position.set(2.4, 1.4, 1.8);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffd28a, 1.6);
  rim.position.set(0.4, 1.8, -2.4);
  scene.add(rim);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 64),
    new THREE.MeshBasicMaterial({ color: 0x06140f, transparent: true, opacity: 0.46, depthWrite: false })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.002;
  scene.add(disc);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.54, 0.57, 64),
    new THREE.MeshBasicMaterial({ color: 0xd8a85b, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.004;
  scene.add(ring);

  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();
  animate();

  canvas.addEventListener('pointerdown', (e) => {
    canvas.dataset.drag = '0';
    canvas.dataset.x = String(e.clientX || 0);
    canvas.dataset.y = String(e.clientY || 0);
  }, { passive: true });
  canvas.addEventListener('pointermove', (e) => {
    const x = Number(canvas.dataset.x || 0);
    const y = Number(canvas.dataset.y || 0);
    if (Math.hypot(e.clientX - x, e.clientY - y) > 8) canvas.dataset.drag = '1';
  }, { passive: true });
  canvas.addEventListener('pointerup', () => {
    if (canvas.dataset.drag === '0') {
      const next = action === 'wave' ? 'dance' : 'wave';
      setAction(next);
    }
  }, { passive: true });
}

function resize() {
  if (!renderer || !camera || !canvas.parentElement) return;
  const w = canvas.parentElement.clientWidth || 1;
  const h = canvas.parentElement.clientHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function collectBones(root) {
  const map = {};
  root.traverse((o) => {
    if (o.isBone) map[o.name] = o;
  });
  return map;
}

function boneKey(name) {
  if (bones[name]) return name;
  const alt = name.replace(/:/g, '_');
  if (bones[alt]) return alt;
  const alt2 = name.replace(/_/g, ':');
  if (bones[alt2]) return alt2;
  const alt3 = name.replace(/[:_]/g, '');
  if (bones[alt3]) return alt3;
  return null;
}

function pose(name, x = 0, y = 0, z = 0) {
  const key = boneKey(name);
  if (!key) return;
  const b = bones[key];
  eTmp.set(x, y, z, 'XYZ');
  qTmp.setFromEuler(eTmp);
  b.quaternion.copy(rest[key]).multiply(qTmp);
}

function initPose() {
  rest = {};
  current = {};
  for (const [name, bone] of Object.entries(bones)) {
    rest[name] = bone.quaternion.clone();
    current[name] = [0, 0, 0];
  }
}

function load() {
  if (loading || loaded) return;
  loading = true;
  setStatus('LOADING');
  loaderEl.hidden = false;
  const gl = new GLTFLoader();
  gl.load(MODEL_URL, (gltf) => {
    model = gltf.scene;
    motionRoot = new THREE.Group();
    motionRoot.name = 'MotionRoot';
    motionRoot.add(model);
    scene.add(motionRoot);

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
      }
    });

    bones = collectBones(model);
    initPose();
    window.__tree3dBones = Object.keys(bones);
    statusEl.dataset.bones = String(window.__tree3dBones.length);
    console.log('TREE3D bones', window.__tree3dBones);

    const box2 = new THREE.Box3().setFromObject(model);
    controls.target.y = box2.min.y + (box2.max.y - box2.min.y) * 0.5;
    camera.position.set(0.62, controls.target.y + 0.42, 1.95);
    controls.update();

    loaded = true;
    loading = false;
    loaderEl.hidden = true;
    setStatus('LIVE', true);
    const wanted = new URLSearchParams(location.search).get('act');
    setAction(ACTIONS.includes(wanted) ? wanted : action);
  }, (e) => {
    if (e.total) setStatus(`${Math.min(100, Math.round(e.loaded / e.total * 100))}%`);
  }, (err) => {
    console.error('TREE3D load error', err);
    loading = false;
    setStatus('ERROR');
    loaderEl.innerHTML = '<b>模型没有加载成功</b><small>检查 assets/xmastree.glb</small>';
  });
}

function actionTargets(t) {
  const out = {
    'mixamorig:LeftArm': [-1.18, 0, 0.04],
    'mixamorig:RightArm': [1.18, 0, -0.04],
    'mixamorig:LeftForeArm': [0, 0, 0],
    'mixamorig:RightForeArm': [0, 0, 0],
    'mixamorig:Spine1': [0, 0, 0],
    'mixamorig:Head': [0, 0, 0],
    'mixamorig:LeftUpLeg': [0, 0, 0],
    'mixamorig:RightUpLeg': [0, 0, 0],
  };
  let swayY = 0;
  let swayZ = 0;
  let bounce = 0;
  let scale = 1;

  if (action === 'idle') {
    const s = Math.sin(t * 1.35);
    out['mixamorig:LeftArm'][2] += s * 0.035;
    out['mixamorig:RightArm'][2] -= s * 0.035;
    out['mixamorig:Spine1'][1] = s * 0.035;
    out['mixamorig:Head'][1] = -s * 0.02;
    swayY = s * 0.018;
    swayZ = s * 0.008;
    bounce = Math.abs(Math.sin(t * 1.35)) * 0.004;
  } else if (action === 'wave') {
    const s = Math.sin(t * 7.5);
    out['mixamorig:RightArm'] = [-1.62, 0.04, -0.1];
    out['mixamorig:RightForeArm'] = [0, 0, s * 0.32];
    out['mixamorig:LeftArm'] = [-1.12, 0, 0.05];
    out['mixamorig:Spine1'][1] = Math.sin(t * 2.2) * 0.06;
    out['mixamorig:Head'][1] = -0.04;
    swayY = Math.sin(t * 2.2) * 0.035;
    swayZ = 0.02;
  } else if (action === 'dance') {
    const s = Math.sin(t * 5.2);
    const c = Math.cos(t * 5.2);
    out['mixamorig:LeftArm'] = [-1.1 + s * 0.14, 0, 0.32 * c];
    out['mixamorig:RightArm'] = [1.1 - s * 0.14, 0, -0.32 * c];
    out['mixamorig:LeftForeArm'] = [0, 0, -0.25 + s * 0.2];
    out['mixamorig:RightForeArm'] = [0, 0, 0.25 - s * 0.2];
    out['mixamorig:Spine1'] = [0, s * 0.12, s * 0.09];
    out['mixamorig:Head'] = [0, -s * 0.08, -s * 0.04];
    out['mixamorig:LeftUpLeg'] = [s * 0.12, 0, 0];
    out['mixamorig:RightUpLeg'] = [-s * 0.12, 0, 0];
    swayY = s * 0.24;
    swayZ = s * 0.035;
    bounce = Math.abs(c) * 0.03;
    scale = 1 + Math.abs(s) * 0.012;
  } else if (action === 'sneeze') {
    const p = Math.min(1, (t - actionStarted) / 0.7);
    const kick = Math.sin(p * Math.PI) * 0.24;
    out['mixamorig:Spine1'] = [-kick * 0.8, 0, 0];
    out['mixamorig:Head'] = [kick * 0.8, 0, 0];
    out['mixamorig:LeftArm'] = [-1.05, 0, kick * 0.6];
    out['mixamorig:RightArm'] = [1.05, 0, -kick * 0.6];
    swayZ = -kick * 0.12;
    bounce = -Math.abs(Math.sin(p * Math.PI)) * 0.012;
    scale = 1 + Math.sin(p * Math.PI) * 0.01;
  }
  return { out, swayY, swayZ, bounce, scale };
}

function animate(now = performance.now()) {
  raf = requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  clock += dt;

  if (loaded && model) {
    const time = clock;
    const { out, swayY, swayZ, bounce, scale } = actionTargets(time);
    for (const [name, target] of Object.entries(out)) {
      const key = boneKey(name);
      if (!key) continue;
      const cur = current[key];
      const k = Math.min(1, dt * (action === 'sneeze' ? 14 : 8));
      cur[0] += (target[0] - cur[0]) * k;
      cur[1] += (target[1] - cur[1]) * k;
      cur[2] += (target[2] - cur[2]) * k;
      pose(name, cur[0], cur[1], cur[2]);
    }
    if (motionRoot) {
      motionRoot.rotation.y = swayY;
      motionRoot.rotation.z = swayZ;
      motionRoot.position.y = bounce;
      motionRoot.scale.setScalar(scale);
    }
    controls.update();
  }
  renderer.render(scene, camera);
}

function setAction(next) {
  if (!ACTIONS.includes(next)) return;
  action = next;
  actionStarted = clock;
  actionBtns.forEach((b) => b.classList.toggle('is-active', b.dataset['3dAction'] === next));
  if (loaded) setStatus(next.toUpperCase(), true);
}

function open() {
  modal.hidden = false;
  document.body.classList.add('tree3d-open');
  try {
    setup();
    requestAnimationFrame(() => {
      resize();
      load();
    });
  } catch (err) {
    console.error('TREE3D setup error', err);
    setStatus('WEBGL ERROR');
    loaderEl.innerHTML = '<b>这台设备没有启动 3D</b><small>请检查 WebGL / 硬件加速</small>';
  }
}

function close() {
  modal.hidden = true;
  document.body.classList.remove('tree3d-open');
}

for (const btn of [openBtn, openToolBtn]) {
  btn?.addEventListener('click', (e) => {
    e.preventDefault();
    open();
  });
}
document.querySelectorAll('[data-close3d]').forEach((el) => el.addEventListener('click', close));
actionBtns.forEach((b) => b.addEventListener('click', () => setAction(b.dataset['3dAction'])));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.hidden) close();
});

if (location.hash === '#3d' || new URLSearchParams(location.search).get('view') === '3d') {
  setTimeout(open, 120);
}

window.tree3d = { open, close, setAction };
