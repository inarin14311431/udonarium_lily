// PSD に添える manifest.json(任意)。レイヤーごとの役割・可動グループ・差分の置き換え先などを、コードを直さずに指定する。
// 形は寛容に読む。次のどれでもよい:
//   [ { "id": "mouth__a", "replace_ids": ["mouth_lip_upper", ...] }, ... ]
//   { "layers": [ ... ], "config": { "yaw": 27, "mouth": { "closed": 0.1 } } }
//   { "layers": { "mouth__a": { "replace_ids": [...] } } }
// 1件の項目: id(または name / layer: レイヤー名)、role、group(head / neck / body)、side(L / R)、
//   variant_of、variant、replace_ids(または replaces)、hidden、depth({z, bulge})、follow(0〜1)、
//   root_anchor([x, y]: 揺れの根元。PSD の座標)、sway(strand: 毛束として揺れる / common: 前髪全体の動きだけ / none: 揺れない)
// いちばん外側に "keyforms" を置くと、角度別の補正も一緒に渡せる(書き方は puppet-keyform.ts)。
// "view_materials" を置くと、視点別の描画素材も読む(研究用。書き方は puppet-view.ts)
import { KeyformData, parseKeyforms } from './puppet-keyform';
import { cleanTuning } from './puppet-tuning';
import { parseViewMaterials, ViewMaterialData } from './puppet-view';
import { PUPPET_ROLES, PuppetConfig, PuppetGroup, PuppetRole, PuppetSide, PuppetSway } from './puppet-format';

export interface LayerOverride {
  role?: PuppetRole;
  group?: PuppetGroup;
  side?: PuppetSide;
  variantOf?: string;
  variant?: string;
  replaces?: string[];
  hidden?: boolean;
  depth?: { z: number, bulge: number };
  follow?: number;
  sway?: PuppetSway; // 髪の揺れ方
  root?: { x: number, y: number };
}

export interface PuppetManifest {
  layers: { [name: string]: LayerOverride };
  config?: PuppetConfig;
  keyforms?: KeyformData;
  views?: ViewMaterialData; // 視点別の描画素材
  warnings: string[];
}

const GROUPS: PuppetGroup[] = ['head', 'neck', 'body'];

export function parseManifest(source: any): PuppetManifest {
  let manifest: PuppetManifest = { layers: {}, warnings: [] };
  let list: any[] = [];
  let entries = Array.isArray(source) ? source : source?.layers ?? source?.parts;
  if (Array.isArray(entries)) list = entries;
  else if (entries && typeof entries === 'object') list = Object.keys(entries).map(key => ({ id: key, ...entries[key] }));
  else manifest.warnings.push('manifest にレイヤーの一覧(layers)がありません');

  for (let item of list) {
    let key = String(item?.id ?? item?.name ?? item?.layer ?? '');
    if (!key) continue;
    let override: LayerOverride = {};
    if (item.role !== undefined) {
      // hair_side のような書き方も、エンジンの役割(hairSide)に直して受け取る
      let role = String(item.role).replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()) as PuppetRole;
      if (PUPPET_ROLES.includes(role)) override.role = role;
      // 制作ツール独自の役割名(garment、mouth_state など)は、エンジンの役割ではないので読み飛ばす(名前から判定する)
    }
    if (item.group !== undefined) {
      if (GROUPS.includes(item.group)) override.group = item.group;
      else manifest.warnings.push(`${key}: 知らないグループ「${item.group}」は使いません`);
    }
    if (item.side === 'L' || item.side === 'R' || item.side === '') override.side = item.side;
    let variantOf = item.variant_of ?? item.variantOf;
    if (typeof variantOf === 'string') override.variantOf = variantOf;
    if (typeof item.variant === 'string') override.variant = item.variant;
    let replaces = item.replace_ids ?? item.replaces;
    if (Array.isArray(replaces)) override.replaces = replaces.map(String);
    if (typeof item.hidden === 'boolean') override.hidden = item.hidden;
    if (item.depth && Number.isFinite(item.depth.z) && Number.isFinite(item.depth.bulge)) override.depth = { z: item.depth.z, bulge: item.depth.bulge };
    let root = item.root_anchor ?? item.root;
    if (Array.isArray(root) && Number.isFinite(root[0]) && Number.isFinite(root[1])) override.root = { x: root[0], y: root[1] };
    if (item.sway === 'strand' || item.sway === 'common' || item.sway === 'none') override.sway = item.sway;
    if (Number.isFinite(item.follow)) override.follow = Math.min(1, Math.max(0, item.follow));
    manifest.layers[key] = override;
  }
  if (source && typeof source === 'object' && !Array.isArray(source) && source.config && typeof source.config === 'object') {
    manifest.config = source.config;
    let { unknown } = cleanTuning(source.config.tuning);
    if (unknown.length) manifest.warnings.push(`config.tuning の ${unknown.join('、')} は、知らない項目か数でないので使いません`);
  }
  if (source?.keyforms) {
    let read = parseKeyforms(source.keyforms);
    if (read.data) manifest.keyforms = read.data;
    manifest.warnings.push(...read.warnings);
  }
  if (source?.view_materials) {
    let read = parseViewMaterials(source.view_materials);
    if (read.data) manifest.views = read.data;
    manifest.warnings.push(...read.warnings);
  }
  return manifest;
}

// レイヤー名(フォルダ付き)に当たる項目を探す。完全に同じ名前、なければ最後の部分だけの名前
export function overrideFor(manifest: PuppetManifest, name: string): LayerOverride {
  if (!manifest) return null;
  return manifest.layers[name] ?? manifest.layers[name.split('/').pop()] ?? null;
}

// replace_ids の項目を、実際のレイヤー名にする(フォルダ付きでも、最後の部分だけでも合う)
export function resolveNames(ids: string[], names: string[]): { names: string[], missing: string[] } {
  let found: string[] = [], missing: string[] = [];
  for (let id of ids) {
    let matched = names.filter(name => name === id || name.split('/').pop() === id);
    if (matched.length) found.push(...matched); else missing.push(id);
  }
  return { names: [...new Set(found)], missing: missing };
}
