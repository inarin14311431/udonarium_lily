import { EffectObject } from '../effect-object';
import { EventSystem } from '../core/system';
import { ObjectStore } from '../core/synchronize-object/object-store';
import { GameCharacter } from '../game-character';
import { TableSelecter } from '../table-selecter';
import { EffectCatalog, EffectEntry } from './effect';

export const CELL = 50;

// 1回で消えるエフェクトの1回分。保存も同期もせず、合図を受けた各自のブラウザが再生する
export interface EffectShot {
  id: number;
  effectIdentifier: string;
  x: number;              // 置いたマスの左上
  y: number;
  z: number;
  size: number;
  rotate: number;
  lift: number;           // 地面からの高さ(px)
  targetIdentifier: string; // コマに付いて動くとき
  startedAt: number;
}

export class EffectShots {
  static shots: EffectShot[] = [];
  private static serial = 0;

  // 絵の読み込みが終わってから始める(始まりを取りこぼさないため)
  static async start(data: Omit<EffectShot, 'id' | 'startedAt'>) {
    let entry = EffectCatalog.instance.find(data.effectIdentifier);
    if (!entry) return;
    let duration = entry.seconds;
    try {
      let frames = await EffectCatalog.instance.frames(entry);
      duration = frames.duration;
    } catch (reason) {
      console.warn(reason);
      return;
    }
    let shot: EffectShot = { ...data, id: ++EffectShots.serial, startedAt: Date.now() };
    EffectShots.shots = [...EffectShots.shots, shot];
    EventSystem.trigger('EFFECT_SHOTS_CHANGED', {});
    setTimeout(() => {
      EffectShots.shots = EffectShots.shots.filter(item => item !== shot);
      EventSystem.trigger('EFFECT_SHOTS_CHANGED', {});
    }, duration * 1000 + 100);
  }

  static listen() {
    EventSystem.register(EffectShots).on('EFFECT_SHOT', event => EffectShots.start(event.data));
  }
}

export interface EffectPlace {
  x: number;   // マスの左上
  y: number;
  z: number;
}

// 盤面の座標が入ったマスの左上
export function cellOf(x: number, y: number, z: number = 0): EffectPlace {
  return { x: Math.floor(x / CELL) * CELL, y: Math.floor(y / CELL) * CELL, z: z };
}

// コマのいるマス(大きいコマは中央のマス)
export function placeOf(character: GameCharacter): EffectPlace {
  let offset = (character.size * CELL - CELL) / 2;
  return { x: character.location.x + offset, y: character.location.y + offset, z: character.posZ };
}

// エフェクトを出す。コマを渡すと、そのコマのマスに出す(「コマに付く」ものは付ける)
export type EffectLife = 'once' | 'stay';

// 出すとき、一瞬(once)かずっと(stay)かを選べる。選ばなければ effects.json の既定値
export function launchEffect(entry: EffectEntry, place: EffectPlace, target: GameCharacter = null, life: EffectLife = null): EffectObject | null {
  let attach = entry.mode === 'attach' && target ? target : null;
  if ((life || entry.life) === 'once') {
    EventSystem.call('EFFECT_SHOT', {
      effectIdentifier: entry.id, x: place.x, y: place.y, z: place.z, size: entry.size, rotate: 0, lift: entry.lift * CELL,
      targetIdentifier: attach ? attach.identifier : ''
    });
    return null;
  }
  let table = TableSelecter.instance.viewTable;
  if (!table) return null;
  let effect = EffectObject.create(entry.id, entry.size);
  effect.lift = entry.lift * CELL;
  effect.location.x = place.x;
  effect.location.y = place.y;
  effect.posZ = place.z;
  if (attach) {
    effect.targetIdentifier = attach.identifier;
    effect.targetName = attach.name;
  }
  table.appendChild(effect);
  return effect;
}

// 右クリックメニューの「一瞬」「ずっと」。既定値のほうに印を付ける
export function lifeChoices(entry: EffectEntry, run: (life: EffectLife) => void): { name: string, action: () => void }[] {
  return (['once', 'stay'] as EffectLife[]).map(life => ({
    name: (entry.life === life ? '◉' : '○') + (life === 'once' ? '一瞬' : 'ずっと'),
    action: () => run(life)
  }));
}

export function attachedEffects(character: GameCharacter): EffectObject[] {
  return ObjectStore.instance.getObjects(EffectObject).filter(effect => effect.targetIdentifier === character.identifier);
}

// ---- チャットの「@名前」 ----
// 例: 「@火花 ゴブリン」→ ゴブリンのマスに火花。名前を省くと、発言したコマのマス

export interface EffectCall {
  entry: EffectEntry;
  target: GameCharacter | null;  // 名前で指したコマ
  life: EffectLife | null;       // 「@名前!」はずっと、「@名前?」は一瞬。なければ既定値
  start: number;                 // 文中の範囲(「@名前 コマ名」の全体)
  end: number;
}

const CALL = /(^|\s)[@＠](\S+)/g;

function findCharacter(name: string): GameCharacter {
  return ObjectStore.instance.getObjects(GameCharacter).find(character => character.isVisibleOnTable && character.name === name) || null;
}

// 「@エフェクト名」のうち、後ろにコマの名前が続くもの。表情・アクションと同じ名前でも、コマを指していればエフェクトとして扱う
export function findTargetedEffectCalls(text: string): EffectCall[] {
  return findEffectCalls(text).filter(call => call.target);
}

export function findEffectCalls(text: string): EffectCall[] {
  let calls: EffectCall[] = [];
  if (!EffectCatalog.instance.entries.length) return calls;
  CALL.lastIndex = 0;
  let match: RegExpExecArray;
  while ((match = CALL.exec(text))) {
    // 呼び名がそのまま登録されていれば(「！」「？」など)、記号の付け外しとは読まない
    let entry = EffectCatalog.instance.findByName(match[2]);
    let life: EffectLife = null;
    if (!entry && /[!?！？]$/.test(match[2])) {
      entry = EffectCatalog.instance.findByName(match[2].slice(0, -1));
      life = /[!！]$/.test(match[2]) ? 'stay' : 'once';
    }
    if (!entry) continue;
    let start = match.index + match[1].length;
    let end = match.index + match[0].length;
    let next = text.slice(end).match(/^\s+(\S+)/);
    let target = next ? findCharacter(next[1]) : null;
    if (target) end += next[0].length;
    end += text.slice(end).match(/^\s*/)[0].length; // 取り除いたあとに空白が残らないよう、後ろの空白も含める
    calls.push({ entry: entry, target: target, life: life, start: start, end: end });
  }
  return calls;
}

// 発言に含まれるエフェクトを出し、その部分を除いた文を返す。出せない(場所が分からない)ものは文に残す
export function runEffectCalls(text: string, calls: EffectCall[], speaker: GameCharacter): string {
  let result = '';
  let cursor = 0;
  for (let call of calls) {
    let target = call.target || (speaker instanceof GameCharacter && speaker.isVisibleOnTable ? speaker : null);
    if (!target) continue;
    launchEffect(call.entry, placeOf(target), target, call.life);
    result += text.slice(cursor, call.start);
    cursor = call.end;
  }
  result += text.slice(cursor);
  return result.replace(/\s+$/, '');
}
