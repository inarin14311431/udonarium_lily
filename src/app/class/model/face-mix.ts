// カメラで動かしている間の、手動の表情との重ね方(three.js を読み込まない部分)。
// ・まばたき、口、目線、頭の向きはカメラを優先する。口を開けた分、目を閉じた分だけ手動の表情を弱める
// ・目を閉じる表情を選んでいるときは、カメラのまばたきを使わず、その表情自体も弱めない(明示的な選択を優先)
// ・眉を指定する表情を選んでいるときは、カメラの眉を使わない
import { closesEyes } from './face-expression';
import { FaceMotion } from './face-motion';

export interface Blocking { blink: boolean; mouth: boolean; }

const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];

export function mixTracked(
  manual: { [name: string]: number },
  motion: FaceMotion,
  has: (name: string) => boolean,
  blocking: (name: string) => Blocking,
  keepMouth = false, // 口を開けても、手動の口の形を弱めない(2Dの顔で、描画側が口角と開きを分けて扱うとき)
): { manual: { [name: string]: number }, motion: FaceMotion } {
  let names = Object.keys(manual);
  let eyesClosed = closesEyes(names);
  let blinkLeft = eyesClosed ? 0 : motion.blinkLeft;
  let blinkRight = eyesClosed ? 0 : motion.blinkRight;
  let blink = Math.max(blinkLeft, blinkRight);
  let mouth = keepMouth ? 0 : Math.min(1, VOWELS.reduce((sum, name) => sum + (motion.expressions[name] || 0), 0));

  let result: { [name: string]: number } = {};
  let add = (name: string, weight: number) => result[name] = Math.min(1, (result[name] || 0) + weight);
  let manualBrow = false;

  for (let name of names) {
    let weight = manual[name];
    // 喜怒哀楽に部品(目・口・眉)があれば、分けて使う。まばたきのたびに顔全体が戻らないようにする
    let parts = [`${name}_eye`, `${name}_mouth`, `brow_${name}`];
    if (parts.some(has)) {
      if (has(parts[0])) add(parts[0], weight * (1 - blink));
      if (has(parts[1])) add(parts[1], weight * (1 - mouth));
      if (has(parts[2])) {
        add(parts[2], weight);
        manualBrow = true;
      }
      continue;
    }
    if (/^brow_/i.test(name)) manualBrow = true;
    let block = blocking(name);
    let closing = /^blink|^toon_.*_(eye|mark)$/i.test(name); // 漫画風の目・漫符も、途中の濃さが無いので弱めない
    // 「閉じる」系は口の動きでも弱めない。弱めるとカメラ併用時に目が閉じなくなる
    let fade = closing ? 0
      : Math.max(block.blink ? blink : 0, block.mouth || VOWELS.includes(name) ? mouth : 0);
    add(name, weight * (1 - fade));
  }

  let expressions: { [name: string]: number } = {};
  for (let name of Object.keys(motion.expressions)) {
    if (has(name) && !(manualBrow && name.startsWith('brow_'))) expressions[name] = motion.expressions[name];
  }
  return { manual: result, motion: { ...motion, blinkLeft: blinkLeft, blinkRight: blinkRight, expressions: expressions } };
}
