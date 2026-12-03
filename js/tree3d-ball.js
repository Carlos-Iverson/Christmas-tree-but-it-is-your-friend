import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MODEL_URL = './assets/xmastree.glb?v=31';
const ACTION_NAMES = {
  chill: 'Chill',
  shuffle: 'Shuffle',
  gorilla: 'Gorilla',
  facepalm: 'Facepalm',
  headbang: 'Headbang',
  armflex: 'ArmFlex',
};
const ONE_SHOT = new Set(['Facepalm']);
const canvas = document.getElementById('mainTree3d');
const loaderEl = document.getElementById('mainTreeLoader');
const dock = document.getElementById('mainTreeActions');
const wrap = document.getElementById('mainTree3dWrap');

if (canvas) init();

function init() {
  let renderer, scene, camera, controls, model, mixer, clips = {}, current = null;
  let loading = false, loaded = false, raf = 0;
  let faceMaterial = null;
  let faceMesh = null;
  let originalFaceMap = null;
  let faceTexture = null;
  let activeAction = 'chill';
  let last = 0;

  const clock = new THREE.Clock();
  const loader = new GLTFLoader();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setClearColor(0x000000, 0);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(28, 1, 0.01, 20);
  camera.position.set(0.62, 0.94, 1.95);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.48, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.minDistance = 1.12;
  controls.maxDistance = 3.1;
  controls.minPolarAngle = 0.72;
  controls.maxPolarAngle = 2.08;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.7;

  scene.add(new THREE.HemisphereLight(0xfff7e8, 0x1d2e25, 3.4));
  scene.add(new THREE.AmbientLight(0xfff4e6, 0.5));
  const key = new THREE.DirectionalLight(0xfff2d6, 1.55);
  key.position.set(-1.4, 2.4, 3.0);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xcde7db, 1.7);
  fill.position.set(2.2, 1.2, 2.4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffd28a, 0.8);
  rim.position.set(0.4, 2.0, -2.4);
  scene.add(rim);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 64),
    new THREE.MeshBasicMaterial({ color: 0x06140f, transparent: true, opacity: 0.4, depthWrite: false })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.001;
  scene.add(disc);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.54, 0.57, 64),
    new THREE.MeshBasicMaterial({ color: 0xd8a85b, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.003;
  scene.add(ring);

  new ResizeObserver(resize).observe(wrap);
  resize();
  animate();
  load();

  function resize() {
    const w = wrap.clientWidth || 1;
    const h = wrap.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function load() {
    if (loading || loaded) return;
    loading = true;
    loader.load(MODEL_URL, (gltf) => {
      model = gltf.scene;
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
      controls.target.y = box2.min.y + (box2.max.y - box2.min.y) * 0.5;
      camera.position.set(0.62, controls.target.y + 0.44, 1.95);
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
          if (typeof window.treeMeSetAction === 'function') window.treeMeSetAction('chill');
          else playAction('chill');
        }
      });

      applyFace(window.__treeFaceData || '');
      const qAct = new URLSearchParams(location.search).get('act');
      playAction(ACTION_NAMES[qAct] ? qAct : (window.__treeAction || activeAction), true);
      loaded = true;
      loading = false;
      loaderEl.hidden = true;
    }, (ev) => {
      if (ev.total) {
        const pct = Math.min(100, Math.round(ev.loaded / ev.total * 100));
        const small = loaderEl.querySelector('small');
        if (small) small.textContent = `模型 / 骨架 / 动作 ${pct}%`;
      }
    }, (err) => {
      console.error('3D load failed', err);
      loading = false;
      loaderEl.innerHTML = '<b>3D 模型加载失败</b><small>检查 assets/xmastree.glb</small>';
    });
  }

  function playAction(name, immediate = false) {
    if (!mixer) {
      activeAction = name;
      return;
    }
    const key = ACTION_NAMES[name] ? name : 'chill';
    const next = clips[ACTION_NAMES[key]];
    if (!next) return;
    if (next === current && !immediate) return;
    if (current) current.fadeOut(immediate ? 0 : 0.18);
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.fadeIn(immediate ? 0 : 0.18);
    next.play();
    current = next;
    activeAction = key;
    document.querySelectorAll('[data-main-action]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mainAction === key);
    });
  }

  function animate() {
    raf = requestAnimationFrame(animate);
    const dt = clock.getDelta();
    if (mixer) mixer.update(dt);
    controls.update();
    renderer.render(scene, camera);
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
      // The ball's front UV is a full circle, so the face is drawn full-bleed.
      // No green border is left around the face.
      const ratio = Math.max(S / img.width, S / img.height);
      const w = img.width * ratio;
      const h = img.height * ratio;
      ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);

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
      faceMaterial.depthTest = false;
      faceMaterial.depthWrite = false;
      if (faceMesh) faceMesh.renderOrder = 3;
      faceMaterial.needsUpdate = true;
    };
    img.src = dataUrl;
  }

  window.addEventListener('tree:face', (e) => applyFace(e.detail?.dataUrl || ''));
  window.addEventListener('tree:action', (e) => playAction(e.detail?.action || 'idle'));

  if (dock) {
    dock.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-main-action]');
      if (!btn) return;
      const next = btn.dataset.mainAction;
      if (typeof window.treeMeSetAction === 'function') window.treeMeSetAction(next);
      else playAction(next);
    });
  }

  // expose for debugging / future Mixamo clip swaps
  window.tree3dMain = {
    playAction,
    applyFace,
    get clips() { return clips; },
    get currentAction() { return current; },
    get mixer() { return mixer; },
    get faceMaterial() { return faceMaterial; },
    get model() { return model; },
    get camera() { return camera; },
    get controls() { return controls; },
  };
}
