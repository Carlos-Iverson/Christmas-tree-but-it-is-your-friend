/**
 * TREE ME — share server
 * ---------------------------------------------------------------------------
 * Zero dependencies. Runs on any Node 18+ box (your cloud VPS), or locally:
 *
 *   node server/index.mjs --port 8787
 *
 * It serves the static site AND the tiny share API from the same origin, so
 * there is no CORS to fight and the QR can point at the same host.
 *
 *   POST /api/trees          store a snapshot -> { id, url }
 *   GET  /api/trees/:id      read a snapshot
 *   GET  /api/stats          { trees, today }
 *
 * Storage: one JSON file per tree under data/trees/.
 * Quota:   per-IP daily + hourly caps, plus a global ceiling.
 */

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DATA = join(ROOT, 'data');
const TREES = join(DATA, 'trees');

const PORT = Number(process.env.PORT || arg('--port') || 8787);
const HOST = process.env.HOST || arg('--host') || '0.0.0.0';

/** Public origin used inside the QR link. Set to https://your-domain after deploy. */
const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || arg('--origin') || '').replace(/\/+$/, '');

/** Moderation / abuse limits — tune these two knobs first. */
const LIMITS = {
  perIpPerDay: Number(process.env.QUOTA_DAY || 8),
  perIpPerHour: Number(process.env.QUOTA_HOUR || 4),
  maxTrees: Number(process.env.MAX_TREES || 20000),
  maxBody: 1_500_000,
  maxOrnaments: 24,
  maxFace: 420_000,
  dedupeMs: 10 * 60 * 1000,
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}

/* ------------------------------------------------------------------ quota */

const ipBuckets = new Map();   // ip -> { day, dayCount, hour, hourCount }
const recent = new Map();      // payload hash -> { id, at }

function takeQuota(ip) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const hour = now.toISOString().slice(0, 13);
  let b = ipBuckets.get(ip);
  if (!b) { b = { day, dayCount: 0, hour, hourCount: 0 }; ipBuckets.set(ip, b); }
  if (b.day !== day) { b.day = day; b.dayCount = 0; }
  if (b.hour !== hour) { b.hour = hour; b.hourCount = 0; }
  if (b.dayCount >= LIMITS.perIpPerDay) return { ok: false, reason: 'day' };
  if (b.hourCount >= LIMITS.perIpPerHour) return { ok: false, reason: 'hour' };
  b.dayCount++;
  b.hourCount++;
  return { ok: true };
}

/* ------------------------------------------------------------------ store */

async function ensureDirs() {
  await mkdir(TREES, { recursive: true }).catch(() => {});
}

async function countTrees() {
  try {
    const files = await readdir(TREES);
    return files.filter((f) => f.endsWith('.json')).length;
  } catch { return 0; }
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function newId() {
  const bytes = randomBytes(9);
  let id = '';
  for (let i = 0; i < 9; i++) id += ALPHABET[bytes[i] % ALPHABET.length];
  return id;
}

/* ------------------------------------------------------------- validation */

const clean = (v, max) => (typeof v === 'string'
  ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  : '');

// 不允许在昵称/署名里塞链接或联系方式
const hasSpam = (v) => /(https?:\/\/|www\.|\.com\b|\.cn\b|@[a-z0-9_]{2,}|微信|加V|代练)/i.test(String(v || ''));

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, num(v)));

function cleanAnchor(a) {
  if (!a || typeof a !== 'object') return null;
  const bone = clean(a.bone, 24);
  if (!bone) return null;
  const local = Array.isArray(a.local) ? a.local.slice(0, 3).map((n) => +num(n).toFixed(4)) : null;
  if (!local || local.length !== 3) return null;
  const out = { bone, local };
  if (Number.isInteger(a.meshIdx) && Array.isArray(a.tri) && a.tri.length === 3
    && Array.isArray(a.bary) && a.bary.length === 3) {
    out.meshIdx = a.meshIdx;
    out.tri = a.tri.map((n) => Math.trunc(num(n)));
    out.bary = a.bary.map((n) => +clamp(n, -1, 2).toFixed(4));
    out.push = +clamp(a.push, -1, 1).toFixed(4);
  }
  return out;
}

function cleanSnapshot(body) {
  if (!body || typeof body !== 'object') return null;
  // 树名里如果有链接/联系方式，剥掉而不是整单拒绝
  let name = clean(body.name, 20);
  if (hasSpam(name)) name = name.replace(/(https?:\/\/\S+|www\.\S+|\S+@\S+|\.com\b)/gi, '').trim();
  if (!name) name = 'MY TREE';
  const theme = ['night', 'room', 'paper', 'galaxy'].includes(body.theme) ? body.theme : 'night';
  let blessing = clean(body.blessing, 50);
  if (hasSpam(blessing)) blessing = blessing.replace(/(https?:\/\/\S+|www\.\S+)/gi, '').trim();
  const action = clean(body.action, 20) || 'greeting';
  const face = typeof body.face === 'string' && /^data:image\//.test(body.face)
    && body.face.length <= LIMITS.maxFace ? body.face : '';
  const ornaments = Array.isArray(body.ornaments)
    ? body.ornaments.slice(0, LIMITS.maxOrnaments).map((o) => {
      if (!o || typeof o !== 'object') return null;
      const id = clean(o.id, 30);
      const anchor = cleanAnchor(o.anchor);
      if (!id || !anchor) return null;
      return { id, uid: clean(o.uid, 30) || id, anchor };
    }).filter(Boolean)
    : [];
  // 空树也允许分享
  let view = null;
  if (body.view && typeof body.view === 'object') {
    const a = num(body.view.azimuth), pl = num(body.view.polar), d = num(body.view.distance);
    const tv = Array.isArray(body.view.target) && body.view.target.length === 3 ? body.view.target.map((n) => +num(n).toFixed(3)) : null;
    if ([a, pl, d].every(Number.isFinite) && tv) {
      view = { azimuth: +clamp(a, -6.2832, 6.2832).toFixed(4), polar: +clamp(pl, 0.15, Math.PI - 0.15).toFixed(4), distance: +clamp(d, 0.8, 8).toFixed(4), target: tv, spin: +clamp(num(body.view.spin), -12.566, 12.566).toFixed(4) };
    }
  }

  const author = body.author && typeof body.author === 'object'
    ? { name: clean(body.author.name, 20), url: clean(body.author.url, 120) }
    : null;
  return { v: 2, name, theme, action, face, blessing, view, ornaments, author, createdAt: Date.now(), views: 0 };
}

/* ------------------------------------------------------------------ http */

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body)
      ? 'application/json; charset=utf-8' : (headers['Content-Type'] || 'application/octet-stream'),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve_, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > LIMITS.maxBody) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve_(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const publicBase = (req) => {
  if (PUBLIC_ORIGIN) return PUBLIC_ORIGIN;
  const host = req.headers.host || `localhost:${PORT}`;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0] || 'http';
  return `${proto}://${host}`;
};

const clientIp = (req) => {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
};

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = normalize(join(ROOT, decodeURIComponent(rel)));
  if (!file.startsWith(ROOT)) return send(res, 403, { error: 'forbidden' });
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const data = await readFile(file);
    const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      // 代码类文件必须回源校验，否则改了 js 还得等缓存过期（尤其是动态 import 的模块）
      'Cache-Control': /\.(html|js|mjs|css|webmanifest)$/i.test(file)
        ? 'no-cache'
        : 'public, max-age=86400',
    });
    res.end(data);
  } catch {
    send(res, 404, 'not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  if (req.method === 'OPTIONS') return send(res, 204, '');

  /* ---- create a shared tree ---- */
  if (path === '/api/trees' && req.method === 'POST') {
    let raw;
    try { raw = await readBody(req); } catch (e) {
      return send(res, 413, { error: e.message === 'payload too large' ? 'too large' : 'bad body' });
    }
    let body;
    try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'invalid json' }); }

    const snap = cleanSnapshot(body);
    if (!snap) return send(res, 400, { error: 'invalid snapshot', hint: '这棵树的数据不完整，刷新页面再试一次。' });

    // 同一个树在 10 分钟内重复分享 -> 返回同一个 id，避免刷出一堆副本
    const faceHash = snap.face ? createHash('sha1').update(snap.face).digest('hex') : '';
    const hash = createHash('sha1').update(JSON.stringify([snap.name, snap.theme, snap.action, snap.blessing, faceHash, snap.view, snap.ornaments])).digest('hex');
    const hit = recent.get(hash);
    if (hit && Date.now() - hit.at < LIMITS.dedupeMs) {
      return send(res, 200, { id: hit.id, url: `${publicBase(req)}/view.html?id=${hit.id}`, reused: true });
    }

    if (await countTrees() >= LIMITS.maxTrees) {
      return send(res, 503, { error: 'this toy is full for today' });
    }
    const quota = takeQuota(clientIp(req));
    if (!quota.ok) {
      return send(res, 429, {
        error: quota.reason === 'day' ? 'daily limit reached' : 'slow down a moment',
        hint: quota.reason === 'day'
          ? `同一网络今天已经做了 ${LIMITS.perIpPerDay} 棵树，明天再来`
          : '你刚做过了，等一小时再试',
      });
    }

    await ensureDirs();
    let id = newId();
    for (let i = 0; i < 5; i++) {
      try { await stat(join(TREES, id + '.json')); id = newId(); } catch { break; }
    }
    snap.id = id;
    await writeFile(join(TREES, id + '.json'), JSON.stringify(snap), 'utf8');
    recent.set(hash, { id, at: Date.now() });

    return send(res, 201, { id, url: `${publicBase(req)}/view.html?id=${id}` });
  }

  /* ---- read a shared tree ---- */
  const m = path.match(/^\/api\/trees\/([a-z0-9]{6,16})$/);
  if (m && req.method === 'GET') {
    try {
      const file = join(TREES, m[1] + '.json');
      const snap = JSON.parse(await readFile(file, 'utf8'));
      snap.views = (snap.views || 0) + 1;
      writeFile(file, JSON.stringify(snap), 'utf8').catch(() => {});
      return send(res, 200, snap);
    } catch {
      return send(res, 404, { error: 'not found' });
    }
  }

  if (path === '/api/stats') {
    return send(res, 200, { trees: await countTrees() });
  }

  return serveStatic(req, res, path);
});

await ensureDirs();
server.listen(PORT, HOST, () => {
  const shown = PUBLIC_ORIGIN || `http://localhost:${PORT}`;
  console.log(`TREE ME server  →  ${shown}`);
  console.log(`  static root   : ${ROOT}`);
  console.log(`  trees stored  : ${TREES}`);
  console.log(`  quota         : ${LIMITS.perIpPerHour}/h, ${LIMITS.perIpPerDay}/day per IP`);
});
