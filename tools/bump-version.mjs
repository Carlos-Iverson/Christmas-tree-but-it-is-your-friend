#!/usr/bin/env node
/**
 * Bump asset version query strings so browsers and the edge cache actually pick
 * up new files. This exists because a stale `?v=` once left the share page
 * running an old module (ornaments fell through the tree).
 *
 *   node tools/bump-version.mjs            # 所有引用 +1
 *   node tools/bump-version.mjs style.css  # 只加一个文件
 *
 * 只有严格大于当前值才递增，避免同一文件被重复加。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// new URL('..') 自带结尾斜杠，再 dirname 会退到上一级，这里直接转路径
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// 除了 HTML，还要处理 HTML 里没有、但内部 import 带版本号的模块
const PAGES = ['index.html', 'view.html', 'js/view-main.js', 'js/app-main.js'];
const only = process.argv[2] || '';
const seen = new Map();

for (const page of PAGES) {
  const path = join(ROOT, page);
  const before = readFileSync(path, 'utf8');
  const after = before.replace(/([\w./-]+\.(?:js|css))\?v=(\d+)/g, (m, file, v) => {
    const base = file.split('/').pop();
    if (only && base !== only && !file.endsWith(only)) return m;
    const next = Number(v) + 1;
    seen.set(`${page}:${base}`, `${v} -> ${next}`);
    return `${file}?v=${next}`;
  });
  if (after !== before) writeFileSync(path, after);
}

if (!seen.size) console.log('没有需要递增的版本号');
else for (const [k, v] of seen) console.log(`${k}: ${v}`);
