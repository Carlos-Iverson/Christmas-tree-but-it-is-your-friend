/**
 * Local harness for worker/index.js — runs the real Worker code against a real
 * SQLite database (node:sqlite) with a tiny D1 shim, so the SQL and the quota
 * logic are exercised without deploying.
 *
 *   node worker/test-local.mjs
 */

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const worker = (await import('./index.js')).default;

/* ---- D1 shim -------------------------------------------------------- */
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(join(HERE, 'schema.sql'), 'utf8'));

const toD1Row = (row) => (row ? { ...row } : null);

const DB = {
  prepare(sql) {
    return {
      bind(...args) {
        return {
          async first() {
            const stmt = db.prepare(sql);
            return toD1Row(stmt.get(...args));
          },
          async all() {
            const stmt = db.prepare(sql);
            return { results: stmt.all(...args).map(toD1Row) };
          },
          async run() {
            const stmt = db.prepare(sql);
            stmt.run(...args);
            return { success: true };
          },
        };
      },
      async first() {
        const stmt = db.prepare(sql);
        return toD1Row(stmt.get());
      },
    };
  },
};

const ASSETS = {
  async fetch(request) {
    const url = new URL(request.url);
    return new Response(`asset:${url.pathname}`, { status: 200 });
  },
};

// 固定配额，保证断言稳定（生产默认 12/h、30/day）
const env = { DB, ASSETS, QUOTA_HOUR: '4', QUOTA_DAY: '30' };
const origin = 'https://tree-me.example.workers.dev';

const snapshot = (name) => ({
  name,
  theme: 'night',
  action: 'greeting',
  face: '',
  author: { name: '小林', url: 'https://example.com/x' },
  ornaments: [
    { id: 'bell', uid: 'o_a', anchor: { bone: 'Spine02', local: [0.02, 0.26, 0.15], meshIdx: 0, tri: [1, 2, 3], bary: [0.3, 0.3, 0.4], push: -0.018 } },
    { id: 'wreath', uid: 'o_b', anchor: { bone: 'Spine01', local: [-0.03, 0.2, 0.16], meshIdx: 0, tri: [4, 5, 6], bary: [0.2, 0.5, 0.3], push: -0.018 } },
  ],
});

const post = (body, ip = '1.1.1.1') => worker.fetch(new Request(`${origin}/api/trees`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
  body: JSON.stringify(body),
}), env);

let pass = 0;
let fail = 0;
function check(label, ok, extra = '') {
  if (ok) { pass++; console.log(`  ✓ ${label} ${extra}`); } else { fail++; console.log(`  ✗ ${label} ${extra}`); }
}

console.log('TREE ME worker — local harness\n');

/* 1. create */
const r1 = await post(snapshot('小林的树'));
const j1 = await r1.json();
check('POST /api/trees -> 201', r1.status === 201, JSON.stringify(j1));
check('返回绝对地址', /^https:\/\/tree-me\.example\.workers\.dev\/view\.html\?id=[a-z0-9]+$/.test(j1.url || ''), j1.url);

/* 2. dedupe */
const r2 = await post(snapshot('小林的树'));
const j2 = await r2.json();
check('10 分钟内重复分享复用 id', j2.id === j1.id && j2.reused === true, j2.id);

/* 3. read */
const r3 = await worker.fetch(new Request(`${origin}/api/trees/${j1.id}`), env);
const j3 = await r3.json();
check('GET 读回同一棵树', r3.status === 200 && j3.name === '小林的树' && j3.ornaments.length === 2);
check('作者链接保留', j3.author?.url === 'https://example.com/x');
check('views 累加', j3.views >= 1, `views=${j3.views}`);

/* 4. 404 */
const r4 = await worker.fetch(new Request(`${origin}/api/trees/zzzzzzzzz`), env);
check('未知 id -> 404', r4.status === 404);

/* 5. 校验 */
const r5 = await post({ name: '', ornaments: [] });
check('完全空快照 -> 400', r5.status === 400);

// 树名带链接：不整单拒绝，剥掉链接后入库
const r6 = await post({ name: '有链接 https://spam.com', ornaments: snapshot('x').ornaments });
const j6 = await r6.json();
check('树名带链接 -> 201 并剥离', r6.status === 201 && !/https?:|spam/.test((await (await worker.fetch(new Request(`${origin}/api/trees/${j6.id}`), env)).json()).name));

// 没有任何挂饰也允许分享
const r6b = await post({ name: '空树', ornaments: [] });
check('0 件挂饰 -> 201', r6b.status === 201);

/* 6. 配额（换个 IP，连做 5 次：第 5 次应 429，因为 4/h） */
const codes = [];
for (let i = 0; i < 5; i++) {
  const r = await post(snapshot(`配额树${i}`), '9.9.9.9');
  codes.push(r.status);
}
check('每小时第 5 次 -> 429', codes[4] === 429, codes.join(','));

/* 7. stats */
const r7 = await worker.fetch(new Request(`${origin}/api/stats`), env);
const j7 = await r7.json();
check('/api/stats 计数正确', j7.trees === 7, `trees=${j7.trees}`);

/* 8. 静态资源透传 */
const r8 = await worker.fetch(new Request(`${origin}/view.html?id=x`), env);
check('非接口请求交给 ASSETS', (await r8.text()).startsWith('asset:/view.html'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
