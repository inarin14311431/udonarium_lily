// VRMモデルの配信用 Worker。
// R2 は非公開のまま、合言葉が合う相手にだけ models.json と VRM、actions.json と VRMA を返す。
// 合言葉は Worker の Secret(ACCESS_KEY)に置き、ここには書かない。
// 例外: 基本の一覧で "public": true を付けたものは、合言葉なしでも一覧と本体を返す(投稿されたものは公開にならない)。
// 合言葉を知っている人は、VRM・置物(GLB)・エフェクト画像・アクション(VRMA)・2Dの顔(.p2d)を自分で投稿できる(POST /upload)。
// 投稿は user/<id> に「中身のない目印+メタ情報」として置き、一覧(models.json / effects.json / actions.json)に自動で足して返す。

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.vrm$/;
const PROP_NAME = /^props\/[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.glb$/;
const FACE_NAME = /^faces\/[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.p2d$/;
const ACTION_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.vrma$/;
const EFFECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.(webp|png|gif|apng)$/i;
const EFFECT_TYPES = { webp: 'image/webp', png: 'image/png', apng: 'image/png', gif: 'image/gif' };

// 投稿されたもの(VRM・置物GLB・エフェクト・アクション・2Dの顔)は72時間で自動削除する。
// 基本の一覧(models.json等)に載っている運営側のものは対象外。
// 登録時刻(created)が無い・読めない既存データは安全側で削除しない。
const EXPIRY_MS = 72 * 60 * 60 * 1000;

async function cleanupExpired(env, now = Date.now()) {
  const items = await listUploads(env);
  let removed = 0;
  for (const item of items) {
    if (!item.created || now - item.created < EXPIRY_MS) continue;
    const file = item.entry && item.entry.file;
    if (file && /^(props\/|effects\/|actions\/|faces\/)?u-[a-z0-9]+\.[a-z0-9]+$/.test(file)) {
      await env.MODELS.delete(file);
    }
    await env.MODELS.delete(`user/${item.id}`);
    removed++;
  }
  return removed;
}

export default {
  // wrangler.toml の [triggers] crons で定期実行される
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanupExpired(env));
  },
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!['GET', 'POST', 'DELETE'].includes(request.method)) return reply(405, 'method not allowed', cors);
    if (!env.ACCESS_KEY) return reply(500, 'ACCESS_KEY is not set', cors);
    const path = new URL(request.url).pathname;
    // 合言葉を送ってこない人には、公開にしたものだけを返す。違う合言葉は断る
    if (request.method === 'GET' && !request.headers.get('X-Model-Key')) return guest(env, path, cors);
    if (!(await isAllowed(request, env.ACCESS_KEY))) return reply(401, 'unauthorized', cors);

    const owner = await ownerHash(request);

    // 各自のアップロード(合言葉を知っている人が投稿でき、投稿した本人だけが消せる)
    if (request.method === 'POST' && path === '/upload') return upload(request, env, cors, owner);
    if (request.method === 'DELETE') {
      const target = path.match(/^\/uploads\/(u-[a-z0-9]+)$/);
      return target ? remove(env, cors, owner, target[1]) : reply(404, 'not found', cors);
    }
    if (request.method !== 'GET') return reply(405, 'method not allowed', cors);

    if (path === '/models.json') return withUploads(env, 'models.json', ['model', 'prop', 'face2d'], cors, owner);

    if (path === '/actions.json') return withUploads(env, 'actions.json', ['action'], cors, owner);
    const action = path.match(/^\/actions\/([^/]+)$/);
    if (action && ACTION_NAME.test(action[1])) {
      return serve(env, `actions/${action[1]}`, 'model/gltf-binary', 'private, max-age=31536000, immutable', cors);
    }

    if (path === '/effects.json') return withUploads(env, 'effects.json', ['effect'], cors, owner);
    const effect = path.match(/^\/effects\/([^/]+)$/);
    if (effect && EFFECT_NAME.test(effect[1])) {
      const type = EFFECT_TYPES[effect[1].slice(effect[1].lastIndexOf('.') + 1).toLowerCase()];
      return serve(env, `effects/${effect[1]}`, type, 'private, max-age=31536000, immutable', cors);
    }

    const match = path.match(/^\/files\/(.+)$/);
    if (match && (FILE_NAME.test(match[1]) || PROP_NAME.test(match[1]) || FACE_NAME.test(match[1]))) {
      // 中身を差し替えるときはファイル名を変える運用なので、長くキャッシュしてよい
      return serve(env, match[1], fileType(match[1]), 'private, max-age=31536000, immutable', cors);
    }
    return reply(404, 'not found', cors);
  }
};

// 合言葉なし。公開にしていないものは、あるかどうかも分からないように 401 を返す
async function guest(env, path, cors) {
  const list = path.match(/^\/(models|actions|effects)\.json$/);
  if (list) {
    return new Response(JSON.stringify(await publicEntries(env, `${list[1]}.json`)), {
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }
  const cache = 'private, max-age=31536000, immutable';
  const file = path.match(/^\/files\/(.+)$/);
  if (file && (FILE_NAME.test(file[1]) || PROP_NAME.test(file[1]) || FACE_NAME.test(file[1]))) {
    const entries = await publicEntries(env, 'models.json');
    if (entries.some(entry => entry.file === file[1] || entry.hqFile === file[1])) {
      return serve(env, file[1], fileType(file[1]), cache, cors);
    }
  }
  const action = path.match(/^\/actions\/([^/]+)$/);
  if (action && ACTION_NAME.test(action[1])) {
    const key = `actions/${action[1]}`;
    if ((await publicEntries(env, 'actions.json')).some(entry => entry.file === key)) {
      return serve(env, key, 'model/gltf-binary', cache, cors);
    }
  }
  const effect = path.match(/^\/effects\/([^/]+)$/);
  if (effect && EFFECT_NAME.test(effect[1])) {
    const key = `effects/${effect[1]}`;
    if ((await publicEntries(env, 'effects.json')).some(entry => entry.file === key)) {
      return serve(env, key, EFFECT_TYPES[key.slice(key.lastIndexOf('.') + 1).toLowerCase()], cache, cors);
    }
  }
  return reply(401, 'unauthorized', cors);
}

function fileType(key) {
  return key.endsWith('.p2d') ? 'application/octet-stream' : 'model/gltf-binary';
}

async function publicEntries(env, key) {
  return (await readList(env, key)).filter(entry => entry && entry.public === true);
}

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
    headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'X-Model-Key, X-Owner-Token, X-Upload-Meta, Content-Type';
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

// ---- 各自のアップロード ----

const LIMITS = { model: 50 * 1024 * 1024, prop: 30 * 1024 * 1024, effect: 3 * 1024 * 1024, action: 10 * 1024 * 1024, face2d: 20 * 1024 * 1024 };
const MAX_PER_OWNER = 40;
const MAX_TOTAL = 600;

// 投稿者の目印。ブラウザが作った乱数(X-Owner-Token)のハッシュだけを保存し、元の値は保存しない
async function ownerHash(request) {
  const token = request.headers.get('X-Owner-Token') || '';
  if (token.length < 16 || 200 < token.length) return '';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`owner:${token}`));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

// R2 の基本の一覧に、投稿された分を足して返す。投稿は customMetadata に1件分を持つので、一覧の取得は1回で済む
async function withUploads(env, baseKey, kinds, cors, owner) {
  await cleanupExpired(env); // 一覧取得のついでに期限切れを掃除する
  const base = await readList(env, baseKey);
  const posted = (await listUploads(env)).filter(item => kinds.includes(item.kind));
  posted.sort((a, b) => a.created - b.created);
  const entries = posted.map(item => ({ ...item.entry, uploaded: true, mine: !!owner && item.owner === owner, created: item.created || undefined, expiresAt: item.created ? item.created + EXPIRY_MS : undefined }));
  return new Response(JSON.stringify([...base, ...entries]), {
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

async function readList(env, key) {
  const object = await env.MODELS.get(key);
  if (!object) return [];
  try {
    const list = JSON.parse(await object.text());
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return []; // 壊れた一覧は空として扱う
  }
}

async function listUploads(env) {
  const items = [];
  let cursor;
  do {
    const page = await env.MODELS.list({ prefix: 'user/', cursor, include: ['customMetadata'] });
    for (const object of page.objects) {
      const meta = object.customMetadata || {};
      try {
        items.push({ id: object.key.slice(5), kind: meta.kind, owner: meta.owner, created: Number(meta.created) || 0, entry: JSON.parse(meta.entry) });
      } catch (e) { /* 読めない目印は無視 */ }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return items;
}

async function upload(request, env, cors, owner) {
  if (!owner) return reply(400, 'X-Owner-Token is required', cors);
  const kind = new URL(request.url).searchParams.get('kind');
  if (!LIMITS[kind]) return reply(400, 'unknown kind', cors);

  let meta;
  try {
    meta = JSON.parse(decodeURIComponent(request.headers.get('X-Upload-Meta') || '{}'));
  } catch (e) {
    return reply(400, 'bad meta', cors);
  }
  const declared = Number(request.headers.get('Content-Length'));
  if (declared && LIMITS[kind] < declared) return reply(413, `too large (max ${Math.floor(LIMITS[kind] / 1024 / 1024)}MB)`, cors);
  const body = await request.arrayBuffer();
  if (!body.byteLength) return reply(400, 'empty', cors);
  if (LIMITS[kind] < body.byteLength) return reply(413, `too large (max ${Math.floor(LIMITS[kind] / 1024 / 1024)}MB)`, cors);

  await cleanupExpired(env);
  const existing = await listUploads(env);
  if (MAX_TOTAL <= existing.length) return reply(507, 'upload limit reached', cors);
  if (MAX_PER_OWNER <= existing.filter(item => item.owner === owner).length) {
    return reply(429, `1人あたり${MAX_PER_OWNER}件までです。不要なものを削除してください`, cors);
  }

  const id = `u-${randomId()}`;
  let entry, key, type;
  if (kind === 'effect') {
    const image = sniffImage(new Uint8Array(body));
    if (!image) return reply(415, '画像(PNG・動くWebP・GIF)ではありません', cors);
    key = `effects/${id}.${image.extension}`;
    type = image.type;
    entry = effectEntry(id, key, meta);
    if (typeof entry === 'string') return reply(400, entry, cors);
    const label = entry.label.toLowerCase();
    if (existing.some(item => item.kind === 'effect' && String(item.entry.label).toLowerCase() === label)) {
      return reply(409, `「${entry.label}」はもう使われています。別の名前にしてください`, cors);
    }
  } else if (kind === 'action') {
    const gltf = readGlb(body);
    if (!gltf || !(gltf.extensions || {}).VRMC_vrm_animation) return reply(415, 'VRMAではありません', cors);
    key = `actions/${id}.vrma`;
    type = 'model/gltf-binary';
    entry = actionEntry(id, key, meta);
    if (typeof entry === 'string') return reply(400, entry, cors);
    // チャットの「@名前」で呼ぶので、基本の一覧とも名前を重ねない
    const label = entry.label.toLowerCase();
    const taken = [...await readList(env, 'actions.json'), ...existing.filter(item => item.kind === 'action').map(item => item.entry)];
    if (taken.some(item => String(item && item.label).toLowerCase() === label)) {
      return reply(409, `「${entry.label}」はもう使われています。別の名前にしてください`, cors);
    }
  } else if (kind === 'face2d') {
    // 先頭が "P2D1" で、続く4バイト(リトルエンディアン)が見出し(JSON)の長さ
    const bytes = new Uint8Array(body);
    const magic = String.fromCharCode(...bytes.subarray(0, 4));
    const length = 8 <= bytes.length ? new DataView(body).getUint32(4, true) : 0;
    if (magic !== 'P2D1' || !length || bytes.length < 8 + length) return reply(415, '2Dの顔(.p2d)ではありません', cors);
    key = `faces/${id}.p2d`;
    type = 'application/octet-stream';
    entry = modelEntry(id, key, kind, body.byteLength, meta);
    if (typeof entry === 'string') return reply(400, entry, cors);
  } else {
    const gltf = readGlb(body);
    if (!gltf) return reply(415, 'GLB(VRM)ではありません', cors);
    if ((gltf.extensionsRequired || []).includes('KHR_draco_mesh_compression')) {
      return reply(415, 'Draco圧縮のGLBには対応していません', cors);
    }
    const extensions = gltf.extensions || {};
    const isVrm = !!(extensions.VRMC_vrm || extensions.VRM);
    if (kind === 'model' && !isVrm) return reply(415, 'VRMではありません', cors);
    key = kind === 'model' ? `${id}.vrm` : `props/${id}.glb`;
    type = 'model/gltf-binary';
    entry = modelEntry(id, key, kind, body.byteLength, meta);
    if (typeof entry === 'string') return reply(400, entry, cors);
  }

  await env.MODELS.put(key, body, { httpMetadata: { contentType: type } });
  await env.MODELS.put(`user/${id}`, new Uint8Array(0), {
    customMetadata: { kind, owner, created: String(Date.now()), entry: JSON.stringify(entry) }
  });
  return new Response(JSON.stringify({ ...entry, uploaded: true, mine: true }), {
    status: 201, headers: { ...cors, 'Content-Type': 'application/json' }
  });
}

async function remove(env, cors, owner, id) {
  const head = await env.MODELS.head(`user/${id}`);
  if (!head) return reply(404, 'not found', cors);
  if (!owner || !head.customMetadata || head.customMetadata.owner !== owner) {
    return reply(403, '投稿した本人のブラウザからだけ削除できます', cors);
  }
  let file = '';
  try {
    file = JSON.parse(head.customMetadata.entry).file;
  } catch (e) { /* 目印だけ消す */ }
  if (file && /^(props\/|effects\/|actions\/|faces\/)?u-[a-z0-9]+\.[a-z0-9]+$/.test(file)) await env.MODELS.delete(file);
  await env.MODELS.delete(`user/${id}`);
  return new Response(null, { status: 204, headers: cors });
}

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, byte => (byte % 36).toString(36)).join('');
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  return isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function cleanName(value, max) {
  return String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

function modelEntry(id, file, kind, size, meta) {
  const name = cleanName(meta.name, 40);
  if (!name) return '名前を入力してください';
  const entry = { id, name, file, size };
  if (kind === 'prop') {
    entry.kind = 'prop';
    entry.height = clamp(meta.height, 0.1, 10, 1);
    entry.turn = clamp(meta.turn, -180, 180, 0);
  }
  if (kind === 'face2d') entry.kind = 'face2d';
  return entry;
}

function actionEntry(id, file, meta) {
  const label = cleanName(meta.label, 24);
  if (!label) return '名前を入力してください';
  if (/[\s@]/.test(label)) return '名前に空白と @ は使えません';
  return {
    id, label, file,
    end: meta.end === 'return' ? 'return' : 'hold',
    figure: true,
    models: ['*'],
    gesture: null,
    view: meta.view === 'upper' ? 'upper' : 'full'
  };
}

// チャットの「@名前」で呼ぶので、空白や記号 @ は使えない
function effectEntry(id, file, meta) {
  const label = cleanName(meta.label, 24);
  if (!label) return '名前を入力してください';
  if (/[\s@]/.test(label)) return '名前に空白と @ は使えません';
  const mode = ['floor', 'stand', 'attach'].includes(meta.mode) ? meta.mode : 'stand';
  const life = meta.life === 'once' ? 'once' : 'stay';
  const entry = {
    id, label, file, mode, life,
    seconds: clamp(meta.seconds, 0, 30, 0),
    size: clamp(meta.size, 0.1, 20, 1),
    loop: meta.loop !== false && life !== 'once',
    blend: meta.blend === 'add' && mode === 'floor' ? 'add' : 'normal'
  };
  const frames = Math.floor(clamp(meta.frames, 0, 240, 0));
  const columns = Math.floor(clamp(meta.columns, 0, 64, 0));
  if (1 < frames && 0 < columns) {
    entry.frames = frames;
    entry.columns = columns;
    entry.fps = clamp(meta.fps, 1, 60, 12);
  }
  if (meta.pixel === true) entry.pixel = true;
  const lift = clamp(meta.lift, 0, 10, 0);
  if (0 < lift) entry.lift = lift;
  return entry;
}

function sniffImage(bytes) {
  const ascii = (from, length) => String.fromCharCode(...bytes.slice(from, from + length));
  if (8 <= bytes.length && bytes[0] === 0x89 && ascii(1, 3) === 'PNG') return { type: 'image/png', extension: 'png' };
  if (6 <= bytes.length && ascii(0, 4) === 'GIF8') return { type: 'image/gif', extension: 'gif' };
  if (12 <= bytes.length && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { type: 'image/webp', extension: 'webp' };
  return null;
}

// GLB の先頭の JSON を読む(中身が glTF 2.0 かどうかの確認用)
function readGlb(buffer) {
  if (buffer.byteLength < 20) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) return null;
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + length > buffer.byteLength) return null;
  try {
    return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
  } catch (e) {
    return null;
  }
}
