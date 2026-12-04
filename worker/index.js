/**
 * TREE ME — share API for Cloudflare Workers + D1
 * ---------------------------------------------------------------------------
 * Deployed together with the static site as Worker Static Assets, so the site
 * and the API share one origin (no CORS, QR points at the same host).
 *
 *   POST /api/trees        store a snapshot -> { id, url }
 *   GET  /api/trees/:id    read a snapshot
 *   GET  /api/stats        { trees }
 *
 * Everything else falls through to env.ASSETS.
 */

const LIMITS = {
  // 默认值；可在 wrangler.toml 的 [vars] 或 Dashboard 里覆盖
  perIpPerDay: 30,
  perIpPerHour: 12,
  maxTrees: 20000,
  maxBody: 1_500_000,
  maxOrnaments: 24,
  maxFace: 420_000,   // 512px JPEG 约 60~90KB；老的 PNG 数据也能过
  dedupeMs: 10 * 60 * 1000,
};

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function limitsFor(env) {
  return {
    ...LIMITS,
    perIpPerDay: Number(env.QUOTA_DAY || LIMITS.perIpPerDay),
    perIpPerHour: Number(env.QUOTA_HOUR || LIMITS.perIpPerHour),
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith('/api/');

    // 页面和接口同源时不需要 CORS；分成 Pages + Worker 两个域名时靠这两个头
    const cors = isApi ? corsHeaders(request, env) : null;
    if (isApi && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    let res;
    if (url.pathname === '/api/trees' && request.method === 'POST') res = await createTree(request, env);
    else if (url.pathname.match(/^\/api\/trees\/([a-z0-9]{6,16})$/) && request.method === 'GET') {
      res = await readTree(url.pathname.split('/').pop(), env, ctx);
    } else if (url.pathname === '/api/stats') res = await stats(env);
    else if (isApi) res = json({ error: 'not found' }, 404);
    else if (env.ASSETS) return env.ASSETS.fetch(request);
    else if (env.PUBLIC_ORIGIN && (url.pathname === '/' || url.pathname === '/index.html')) {
      return Response.redirect(env.PUBLIC_ORIGIN, 302);
    } else return json({ error: 'not found', hint: 'this worker only serves /api/*' }, 404);

    if (cors) {
      const merged = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors)) merged.set(k, v);
      return new Response(res.body, { status: res.status, headers: merged });
    }
    return res;
  },
};

/** ALLOWED_ORIGIN: '*' 或你的 Pages 域名（逗号分隔可写多个） */
function corsHeaders(request, env) {
  const allow = (env.ALLOWED_ORIGIN || '*').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const ok = allow.includes('*') || allow.includes(origin);
  return {
    'Access-Control-Allow-Origin': allow.includes('*') ? '*' : (ok ? origin : allow[0]),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/* ------------------------------------------------------------------ helpers */

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const clean = (v, max) => (typeof v === 'string'
  ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  : '');

const num = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, num(v)));

// 昵称/署名里不允许塞链接或联系方式
const hasSpam = (v) => /(https?:\/\/|www\.|\.com\b|\.cn\b|@[a-z0-9_]{2,}|微信|加V)/i.test(String(v || ''));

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
  // 完全没有内容（无名字无挂饰）才拒绝，避免垃圾行
  const rawName = clean(body.name, 20);
  const rawOrn = Array.isArray(body.ornaments) ? body.ornaments.length : 0;
  if (!rawName && !rawOrn) return null;

  // 树名里如果有链接/联系方式，剥掉而不是整单拒绝
  let name = rawName;
  if (hasSpam(name)) name = name.replace(/(https?:\/\/\S+|www\.\S+|\S+@\S+|\.com\b)/gi, '').trim();
  if (!name) name = 'MY TREE';

  const theme = ['night', 'room', 'paper', 'galaxy'].includes(body.theme) ? body.theme : 'night';
  // 寄语：最多 50 字，去掉链接和联系方式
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
  // 空树也允许分享：有人只是想发一张没有挂饰的树

  // 相机视角（可选）：让分享页复刻创建者看到的那个角度
  let view = null;
  if (body.view && typeof body.view === 'object') {
    const a = num(body.view.azimuth), pl = num(body.view.polar), d = num(body.view.distance);
    const tv = Array.isArray(body.view.target) && body.view.target.length === 3 ? body.view.target.map((n) => +num(n).toFixed(3)) : null;
    if ([a, pl, d].every(Number.isFinite) && tv) {
      view = {
        azimuth: +clamp(a, -Math.PI * 2, Math.PI * 2).toFixed(4),
        polar: +clamp(pl, 0.15, Math.PI - 0.15).toFixed(4),
        distance: +clamp(d, 0.8, 8).toFixed(4),
        target: tv,
        // 模型自身转角：单指转的是树，不存就会在分享页看到背面
        spin: +clamp(num(body.view.spin), -Math.PI * 4, Math.PI * 4).toFixed(4),
      };
    }
  }

  const author = body.author && typeof body.author === 'object'
    ? { name: clean(body.author.name, 20), url: clean(body.author.url, 120) }
    : null;
  if (author && author.url && !/^https?:\/\//i.test(author.url)) author.url = '';

  return { v: 2, name, theme, action, face, blessing, view, ornaments, author, createdAt: Date.now(), views: 0 };
}

async function sha1Hex(text) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newId() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < 9; i++) id += ALPHABET[bytes[i] % ALPHABET.length];
  return id;
}

// 只有 Pages Function（带共享令牌）转发的 X-Client-IP 才可信。
// 否则任何人伪造这个头就能绕开「每 IP 每小时 N 次」的配额。
const clientIp = (req, env) => {
  const token = env && env.PROXY_TOKEN;
  const proxy = req.headers.get('x-tree-proxy') || '';
  if (token && proxy === token) {
    const forwarded = req.headers.get('x-client-ip');
    if (forwarded) return forwarded;
  }
  return req.headers.get('CF-Connecting-IP')
    || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown';
};

/* ------------------------------------------------------------------ routes */

function viewUrl(origin, id) {
  // Pages 的规范地址是 /view；自建服务器需要 /view.html
  const path = /\.pages\.dev$/.test(origin) ? '/view' : '/view.html';
  return `${origin}${path}?id=${id}`;
}

async function createTree(request, env) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > LIMITS.maxBody) return json({ error: 'too large' }, 413);

  const text = await request.text();
  if (text.length > LIMITS.maxBody) return json({ error: 'too large' }, 413);

  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'invalid json' }, 400); }

  const snap = cleanSnapshot(body);
  if (!snap) return json({ error: 'invalid snapshot', hint: '这棵树的数据不完整，刷新页面再试一次。' }, 400);
  const L = limitsFor(env);

  // 页面部署在 Pages 时，快照里的分享地址要指向前台域名，而不是接口域名
  const reqOrigin = request.headers.get('Origin') || '';
  const origin = (env.PUBLIC_ORIGIN || (/^https?:\/\//.test(reqOrigin) ? reqOrigin : '')).replace(/\/+$/, '')
    || new URL(request.url).origin;

  // 同一棵树 10 分钟内重复分享，返回同一个 id
  const faceSig = snap.face ? await sha1Hex(snap.face) : '';
  const sig = await sha1Hex(JSON.stringify([snap.name, snap.theme, snap.action, snap.blessing, faceSig, snap.view, snap.ornaments]));
  const dup = await env.DB.prepare(
    'SELECT id FROM trees WHERE sig = ? AND created_at > ? LIMIT 1',
  ).bind(sig, Date.now() - LIMITS.dedupeMs).first();
  if (dup) return json({ id: dup.id, url: viewUrl(origin, dup.id), reused: true });

  // 配额
  const ipHash = (await sha1Hex(clientIp(request, env))).slice(0, 16);
  const dayAgo = Date.now() - 86400000;
  const hourAgo = Date.now() - 3600000;
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS day, SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS hour FROM trees WHERE ip = ? AND created_at > ?',
  ).bind(hourAgo, ipHash, dayAgo).first();
  if ((row?.day || 0) >= L.perIpPerDay) {
    return json({ error: 'daily limit reached', hint: `同一网络今天已经做了 ${L.perIpPerDay} 棵树，明天再来` }, 429);
  }
  if ((row?.hour || 0) >= L.perIpPerHour) {
    return json({ error: 'slow down a moment', hint: '你刚做过了，等一会儿再试' }, 429);
  }

  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM trees').first();
  if ((total?.n || 0) >= LIMITS.maxTrees) {
    return json({ error: 'full', hint: '今天的树太多了，明天再来' }, 503);
  }

  const id = newId();
  snap.id = id;
  // 去重必须原子：并发下「先查再插」会各插一行，6 个相同请求会生成 6 棵树。
  // 用 UNIQUE(sig) + INSERT OR IGNORE，冲突时把已存在的那条读回来复用。
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO trees (id, data, created_at, ip, sig)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM trees WHERE ip = ? AND created_at > ?) < ?`,
  ).bind(id, JSON.stringify(snap), Date.now(), ipHash, sig, ipHash, hourAgo, L.perIpPerHour).run();
  const changed = ins && ins.meta ? ins.meta.changes : undefined;
  if (changed === 0) {
    const overLimit = await env.DB.prepare(
      'SELECT COUNT(*) AS hour FROM trees WHERE ip = ? AND created_at > ?',
    ).bind(ipHash, hourAgo).first();
    if ((overLimit?.hour || 0) >= L.perIpPerHour) {
      return json({ error: 'rate limited', hint: `同一网络一小时内最多 ${L.perIpPerHour} 棵，过一会儿再来` }, 429);
    }
    const dup = await env.DB.prepare('SELECT id FROM trees WHERE sig = ? LIMIT 1').bind(sig).first();
    if (dup) return json({ id: dup.id, url: viewUrl(origin, dup.id), reused: true });
  }


  return json({ id, url: viewUrl(origin, id) }, 201);
}

async function readTree(id, env, ctx) {
  try {
    const row = await env.DB.prepare('SELECT data FROM trees WHERE id = ?').bind(id).first();
    if (!row) return json({ error: 'not found' }, 404);
    const snap = JSON.parse(row.data);
    // 不再把浏览量写回 D1：免费额度 10 万行/天，转发高峰会把「新建树」的写入挤掉。
    // 访问量看 Cloudflare Web Analytics 即可。
    snap.views = (snap.views || 0) + 1;
    return new Response(JSON.stringify(snap), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return json({ error: 'not found' }, 404);
  }
}

async function stats(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM trees').first();
  return json({ trees: row?.n || 0 });
}
