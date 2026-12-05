// 沿线公寓比价 · 中转站（Cloudflare Worker）v2
// 1) 价钱搜索：转给 Tavily（key 由 app 带过来，这里不存任何 key）
// 2) 客户 link 追踪：记录客户打开几次、看了什么；也帮你存客户 link 的资料，link 就会很短（要绑一个 KV，名字叫 TRACK）
// 只准 3d.svjproperties.win / 3dporp.netlify.app 用。
export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const ok = /^https:\/\/(3d\.svjproperties\.win|3dporp\.netlify\.app)$/.test(origin);
    const cors = {
      'Access-Control-Allow-Origin': ok ? origin : 'https://3d.svjproperties.win',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Vary': 'Origin'
    };
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!ok) return J({ error: '只准自己的网站用' }, 403);
    if (req.method !== 'POST') return J({ ok: true, track: !!env.TRACK });
    const path = new URL(req.url).pathname;

    /* ---------- 追踪 ---------- */
    if (path === '/new' || path === '/t' || path === '/s' || path === '/g') {
      if (!env.TRACK) return J({ error: '还没绑 KV（TRACK）' }, 501);
      let b = {};
      try { b = JSON.parse(await req.text()); } catch (e) { return J({ error: 'bad' }, 400); }
      const okId = v => typeof v === 'string' && /^[a-z0-9]{6,24}$/.test(v);
      if (path === '/new') {
        if (!okId(b.id) || !okId(b.sk)) return J({ error: 'bad id' }, 400);
        const old = await env.TRACK.get('m:' + b.id, 'json');
        if (old && old.sk !== b.sk) return J({ error: 'exists' }, 409);
        await env.TRACK.put('m:' + b.id, JSON.stringify({ sk: b.sk, t: String(b.t || '').slice(0, 80), c: String(b.c || '').slice(0, 60), at: Date.now(), n: 0, last: 0, ev: [] }));
        let d = false;
        if (typeof b.d === 'string' && b.d.length < 2000000) { await env.TRACK.put('d:' + b.id, b.d); d = true; }
        return J({ ok: true, d });
      }
      if (path === '/g') {
        if (!okId(b.id)) return J({ error: 'bad id' }, 400);
        const d = await env.TRACK.get('d:' + b.id);
        return d ? J({ d }) : J({ error: 'not found' }, 404);
      }
      if (path === '/t') {
        if (!okId(b.id)) return J({ error: 'bad id' }, 400);
        const m = await env.TRACK.get('m:' + b.id, 'json');
        if (!m) return J({ ok: false });
        const e = String(b.e || '').slice(0, 12), x = String(b.x || '').slice(0, 60);
        if (e === 'open') m.n = (m.n || 0) + 1;
        m.last = Date.now();
        m.ev = (m.ev || []).concat([{ e, x, at: m.last }]).slice(-120);
        await env.TRACK.put('m:' + b.id, JSON.stringify(m));
        return J({ ok: true });
      }
      if (path === '/s') {
        const out = {};
        for (const q of (b.list || []).slice(0, 40)) {
          if (!okId(q.id)) continue;
          const m = await env.TRACK.get('m:' + q.id, 'json');
          if (m && m.sk === q.sk) out[q.id] = { n: m.n || 0, last: m.last || 0, ev: m.ev || [] };
        }
        return J(out);
      }
    }

    /* ---------- 价钱搜索（Tavily） ---------- */
    const target = path.startsWith('/extract') ? 'https://api.tavily.com/extract' : 'https://api.tavily.com/search';
    const r = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': req.headers.get('Authorization') || '' },
      body: await req.text()
    });
    return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
};
