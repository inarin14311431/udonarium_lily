// VRMモデルの配信用 Worker。
// R2 は非公開のまま、合言葉が合う相手にだけ models.json と VRM、actions.json と VRMA を返す。
// 合言葉は Worker の Secret(ACCESS_KEY)に置き、ここには書かない。

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.vrm$/;
const PROP_NAME = /^props\/[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.glb$/;
const ACTION_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.vrma$/;
const EFFECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.(webp|png|gif|apng)$/i;
const EFFECT_TYPES = { webp: 'image/webp', png: 'image/png', apng: 'image/png', gif: 'image/gif' };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return reply(405, 'method not allowed', cors);
    if (!env.ACCESS_KEY) return reply(500, 'ACCESS_KEY is not set', cors);
    if (!(await isAllowed(request, env.ACCESS_KEY))) return reply(401, 'unauthorized', cors);

    const path = new URL(request.url).pathname;
    if (path === '/models.json') return serve(env, 'models.json', 'application/json', 'no-store', cors);

    if (path === '/actions.json') return serve(env, 'actions.json', 'application/json', 'no-store', cors);
    const action = path.match(/^\/actions\/([^/]+)$/);
    if (action && ACTION_NAME.test(action[1])) {
      return serve(env, `actions/${action[1]}`, 'model/gltf-binary', 'private, max-age=31536000, immutable', cors);
    }

    if (path === '/effects.json') return serve(env, 'effects.json', 'application/json', 'no-store', cors);
    const effect = path.match(/^\/effects\/([^/]+)$/);
    if (effect && EFFECT_NAME.test(effect[1])) {
      const type = EFFECT_TYPES[effect[1].slice(effect[1].lastIndexOf('.') + 1).toLowerCase()];
      return serve(env, `effects/${effect[1]}`, type, 'private, max-age=31536000, immutable', cors);
    }

    const match = path.match(/^\/files\/(.+)$/);
    if (match && (FILE_NAME.test(match[1]) || PROP_NAME.test(match[1]))) {
      // 中身を差し替えるときはファイル名を変える運用なので、長くキャッシュしてよい
      return serve(env, match[1], 'model/gltf-binary', 'private, max-age=31536000, immutable', cors);
    }
    return reply(404, 'not found', cors);
  }
};

async function serve(env, key, type, cacheControl, cors) {
  const object = await env.MODELS.get(key);
  if (!object) return reply(404, 'not found', cors);
  return new Response(object.body, {
    headers: { ...cors, 'Content-Type': type, 'Content-Length': String(object.size), 'Cache-Control': cacheControl }
  });
}

function reply(status, message, cors) {
  return new Response(message, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOW_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  const headers = { Vary: 'Origin' };
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'X-Model-Key';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

// 日本語の合言葉も使えるよう、ヘッダーには encodeURIComponent した値が入る
async function isAllowed(request, accessKey) {
  let given = '';
  try {
    given = decodeURIComponent(request.headers.get('X-Model-Key') || '');
  } catch (e) {
    return false;
  }
  const [a, b] = await Promise.all([digest(given), digest(accessKey)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.normalize('NFC'))));
}
