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

// よく使う組み合わせ。モデルに全部の表情があるものだけをボタンに出す。追加や調整はここを直せばよい
export interface ExpressionPreset {
  label: string;
  names: string[];
}

export const EXPRESSION_PRESETS: ExpressionPreset[] = [
  { label: '笑顔', names: ['happy'] },
  { label: '満面の笑み', names: ['blink_smile', 'brow_happy', 'happy_mouth'] },
  { label: 'ウインク', names: ['blink_smile_L', 'brow_happy', 'happy_mouth'] },
  { label: '怒り', names: ['angry'] },
  { label: '悲しみ', names: ['sad'] },
  { label: '驚き', names: ['surprised'] },
  { label: '穏やか', names: ['relaxed'] },
  { label: '照れ', names: ['shy'] },
  { label: '眠い', names: ['sleepy'] },
  { label: '困り顔', names: ['brow_sad', 'surprised_mouth'] },
  { label: 'むすっ', names: ['relaxed_eye', 'brow_angry', 'sad_mouth'] },
  { label: 'への字', names: ['brow_angry', 'frown_mouth'] },
  { label: '困り顔(口を閉じる)', names: ['brow_sad', 'troubled_mouth'] },
  { label: 'ニヒルな笑み', names: ['relaxed_eye', 'smirk_mouth_L'] },
  { label: '目を閉じる', names: ['blink'] },
];

export function listPresets(available: ExpressionInfo[]): ExpressionPreset[] {
  return EXPRESSION_PRESETS.filter(preset => preset.names.every(name => available.some(info => info.name === name)));
}

// 小物以外の選択が、このプリセットとちょうど同じか
export function isPresetSelected(selected: string[], available: ExpressionInfo[], preset: ExpressionPreset): boolean {
  let face = selected.filter(name => available.find(info => info.name === name)?.group !== 'prop');
  return face.length === preset.names.length && preset.names.every(name => face.includes(name));
}

// 小物はそのままで顔を入れ替える。もう一度選ぶと解除
export function togglePreset(selected: string[], available: ExpressionInfo[], preset: ExpressionPreset): string[] {
  let props = selected.filter(name => available.find(info => info.name === name)?.group === 'prop');
  return isPresetSelected(selected, available, preset) ? props : [...props, ...preset.names];
}

// ボタンに出す日本語名。分類の見出し(目・眉・口)と合わせて読む。ない名前はそのまま出す
const FEELINGS: { [name: string]: string } = { happy: '喜び', angry: '怒り', sad: '悲しみ', relaxed: '穏やか', surprised: '驚き', shy: '照れ', sleepy: '眠い' };
const LABELS: { [name: string]: string } = {
  ...FEELINGS,
  blink: '閉じる', blinkLeft: '左だけ閉じる', blinkRight: '右だけ閉じる',
  blink_smile: 'にっこり', blink_smile_L: '左ウインク', blink_smile_R: '右ウインク',
  frown_mouth: 'への字', troubled_mouth: '困り口', smirk_mouth_L: '左の口角だけ上げる', smirk_mouth_R: '右の口角だけ上げる',
  aa: 'あ', ih: 'い', ou: 'う', ee: 'え', oh: 'お',
  badge: 'バッジ', saber: 'セイバー',
};

export function expressionLabel(name: string): string {
  let part = /^brow_(.+)$|^(.+)_(?:eye|mouth)$/.exec(name);
  return LABELS[name] || (part && FEELINGS[part[1] || part[2]]) || name;
}

// 目を閉じる表情を選んでいる間は、自動のまばたきを止める
export function closesEyes(selected: string[]): boolean {
  return selected.some(name => /^blink/i.test(name));
}
