/**
 * Pages Function: 把 /api/* 代理到 Worker
 * ---------------------------------------------------------------------------
 * 页面在 tree-me.pages.dev，接口在 *.workers.dev。
 * 国内网络里 workers.dev 经常连不通（pages.dev 能通），所以浏览器只同源访问
 * pages.dev/api/*，由 Cloudflare 内部转给 Worker —— 既避开跨域，也避开被墙的域名。
 */

const API_ORIGIN = 'https://tree-me.l1530572519.workers.dev';

// 只有带着这个令牌的请求，Worker 才相信 X-Client-IP。
// 值来自 Pages 项目环境变量 PROXY_TOKEN（secret），不在仓库里。
// Worker 侧用 wrangler secret 存同一个值，两边必须一致。

export const onRequest = async (context) => {
  const { request } = context;
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return context.next();

  const target = new URL(url.pathname + url.search, API_ORIGIN);

  // 只转发必要头部，避免把 pages.dev 的 Host 带过去
  const headers = new Headers();
  const ct = request.headers.get('Content-Type');
  if (ct) headers.set('Content-Type', ct);
  headers.set('Accept', 'application/json');
  // 代理后 Worker 看到的是 Function 的 IP，这里把真实 IP 传下去用于配额
  const clientIp = request.headers.get('CF-Connecting-IP');
  const proxyToken = context.env && context.env.PROXY_TOKEN;
  if (clientIp) headers.set('X-Client-IP', clientIp);
  // 没有配置令牌就不发：Worker 会退回按 Pages 出口 IP 计数（仍可用，只是配额粗一些）
  if (proxyToken) headers.set('X-Tree-Proxy', proxyToken);

  const init = {
    method: request.method,
    headers,
    // Pages Function 会带上 CF-Connecting-IP，Worker 里的配额按它算
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  const res = await fetch(new Request(target.toString(), init));
  const body = await res.arrayBuffer();
  return new Response(body, {
    status: res.status,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
};
