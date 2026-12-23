/**
 * 組電腦配單助手：AI 中繼服務（Cloudflare Worker）
 *
 * 網頁不能直接放 Claude API 金鑰（放在 GitHub 上任何人都看得到），
 * 所以由這個 Worker 保管金鑰，網頁把問題送到這裡，再由這裡轉給 Claude API。
 *
 * 在 Cloudflare 後台的「設定 → 變數與密鑰」設定：
 *   ANTHROPIC_API_KEY  （密鑰，必填）Claude API 金鑰，在 https://console.anthropic.com 建立
 *   ALLOWED_ORIGIN     （必填）你的網站網址，例如 https://你的帳號.github.io
 *                      有多個網址用逗號分開；測試時可加上 http://localhost:8000
 *   MODEL              （選填）使用的模型，預設 claude-sonnet-5-5
 *   DAILY_LIMIT        （選填）每個訪客每天最多呼叫幾次，預設 100
 *   MAX_TOKENS         （選填）每次回答的長度上限，預設 4096
 *
 * 綁定（選填，但建議）：
 *   KV 命名空間，變數名稱 LIMIT，用來計算每日次數。沒有綁定就不限制次數。
 */

const API = 'https://api.anthropic.com/v1/messages';
const MAX_IMAGES = 4;
const MAX_MESSAGES = 80;
const MAX_TOOLS = 10;
const MAX_BODY = 20 * 1024 * 1024;

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGIN || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : allowed[0] || 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (status, obj) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
      });

    if (req.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (!okOrigin) return reply(403, { code: 'origin', message: '這個網址沒有被允許使用，請檢查 ALLOWED_ORIGIN' });
    if (req.method !== 'POST') return reply(405, { code: 'method' });
    if (!env.ANTHROPIC_API_KEY) return reply(500, { code: 'no_key', message: '還沒有設定 ANTHROPIC_API_KEY' });
    if ((+req.headers.get('content-length') || 0) > MAX_BODY) return reply(413, { code: 'too_large' });

    let input;
    try {
      input = await req.json();
    } catch {
      return reply(400, { code: 'bad_json' });
    }

    // 只接受需要的欄位，其餘（模型、長度上限等）由這裡決定
    const messages = input && input.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES)
      return reply(400, { code: 'bad_messages' });
    let images = 0;
    for (const m of messages) {
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) return reply(400, { code: 'bad_messages' });
      if (Array.isArray(m.content)) {
        for (const c of m.content) if (c && c.type === 'image') images++;
      } else if (typeof m.content !== 'string') return reply(400, { code: 'bad_messages' });
    }
    if (images > MAX_IMAGES) return reply(400, { code: 'too_many_images' });

    // 每個訪客每天的次數上限
    if (env.LIMIT) {
      const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
      const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // 台灣日期
      const key = `${day}:${ip}`;
      const used = +(await env.LIMIT.get(key)) || 0;
      if (used >= (+env.DAILY_LIMIT || 100)) return reply(429, { code: 'rate_limited', message: '今天的使用次數已達上限' });
      await env.LIMIT.put(key, String(used + 1), { expirationTtl: 2 * 86400 });
    }

    const body = {
      model: env.MODEL || 'claude-sonnet-5-5',
      max_tokens: Math.min(+env.MAX_TOKENS || 4096, 16000),
      stream: true,
      messages,
    };
    if (Array.isArray(input.tools) && input.tools.length) {
      body.tools = input.tools.slice(0, MAX_TOOLS).map((t) => ({
        name: String(t.name || '').slice(0, 64),
        description: String(t.description || '').slice(0, 4000),
        input_schema: t.input_schema && typeof t.input_schema === 'object' ? t.input_schema : { type: 'object', properties: {} },
      }));
    }

    const up = await fetch(API, {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!up.ok) {
      const detail = await up.text();
      console.log('Claude API error', up.status, detail.slice(0, 500));
      const busy = up.status === 429 || up.status === 529;
      return reply(busy ? 429 : 502, { code: busy ? 'rate_limited' : 'upstream', status: up.status });
    }
    // 直接把串流轉給網頁，回答會一個字一個字出現
    return new Response(up.body, {
      headers: { ...cors, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
    });
  },
};
