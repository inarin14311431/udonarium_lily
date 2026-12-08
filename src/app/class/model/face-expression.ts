// 顔ウィンドウで選べる表情の分類と、選び方の規則(three.js を読み込まない部分)

// face: 顔全体 / eye・brow・mouth: 部分(1つずつ重ねられる) / prop: 小物などのオン・オフ
export type ExpressionGroup = 'face' | 'eye' | 'brow' | 'mouth' | 'prop';

export interface ExpressionInfo {
  name: string;
  group: ExpressionGroup;
}

// ボタンに出さないもの。neutral は「解除」、look〜 は目線(顔の動きで扱う)
const HIDDEN = ['neutral', 'lookUp', 'lookDown', 'lookLeft', 'lookRight'];
const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];

function groupOf(name: string, isBinary: boolean): ExpressionGroup {
  if (isBinary) return 'prop';
  if (/^blink|_eye$/i.test(name)) return 'eye';
  if (/^brow_/i.test(name)) return 'brow';
  if (VOWELS.includes(name) || /_mouth$/i.test(name)) return 'mouth';
  return 'face';
}

export function listExpressions(expressions: { expressionName: string, isBinary: boolean }[]): ExpressionInfo[] {
  return expressions.filter(expression => !HIDDEN.includes(expression.expressionName))
    .map(expression => ({ name: expression.expressionName, group: groupOf(expression.expressionName, expression.isBinary) }));
}

// 同期する値は表情名をカンマでつないだ文字列
export function parseSelection(text: string): string[] {
  return (text || '').split(',').filter(name => 0 < name.length);
}

export function toggleExpression(selected: string[], available: ExpressionInfo[], name: string): string[] {
  if (selected.includes(name)) return selected.filter(other => other !== name);
  let group = (target: string) => available.find(info => info.name === target)?.group;
  let added = group(name);
  if (added === 'prop') return [...selected, name];
  // 顔全体を選んだら小物以外を入れ替える。部分は同じ場所のものだけ入れ替える
  let kept = selected.filter(other => added === 'face' ? group(other) === 'prop' : group(other) !== added);
  return [...kept, name];
}

// 目を閉じる表情を選んでいる間は、自動のまばたきを止める
export function closesEyes(selected: string[]): boolean {
  return selected.some(name => /^blink/i.test(name));
}
