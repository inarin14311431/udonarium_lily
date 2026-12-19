import { closesEyes, expressionLabel, listPresets, toggleExpression, togglePreset } from './face-expression';
import { mixTracked } from './face-mix';
import { FaceMotion } from './face-motion';
import { emptyShape, expressionShape, hasPuppetShape, puppetExpressions } from './puppet-expression';
import { roleOf } from './puppet-format';
import { drawToon, popScale, TOON_NAMES, TOON_SYMBOLS, toonMotion, toonsOf } from './puppet-toon';

describe('puppet-toon', () => {
  const available = puppetExpressions();
  const group = (name: string) => available.find(info => info.name === name)?.group;

  it('名前は重ならず、目・口・漫符の段に分かれ、日本語の名前がある', () => {
    expect(new Set(TOON_NAMES).size).toBe(TOON_SYMBOLS.length);
    expect(group('toon_cross_eye')).toBe('eye');
    expect(group('toon_heart_eye')).toBe('eye');
    expect(group('toon_wave_mouth')).toBe('mouth');
    expect(group('toon_tears_mark')).toBe('mark');
    let labels = available.map(info => expressionLabel(info.name));
    for (let name of TOON_NAMES) expect(labels.filter(label => label === expressionLabel(name)).length).withContext(name).toBe(1);
  });

  it('基本素材は、どれも何か描かれていて、絵の端で切れていない', () => {
    for (let symbol of TOON_SYMBOLS) {
      let canvas = drawToon(symbol, '#402030', 96), data = canvas.getContext('2d').getImageData(0, 0, 96, 96).data;
      let inked = 0, edge = 0;
      for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
        if (data[(y * 96 + x) * 4 + 3] < 8) continue;
        inked++;
        if (x === 0 || y === 0 || x === 95 || y === 95) edge++;
      }
      expect(inked).withContext(symbol.id).toBeGreaterThan(80);
      expect(edge).withContext(symbol.id).toBe(0);
    }
  });

  it('目と口は 1 つずつ、漫符はいくつでも。強さ 0 や知らない名前は描かない', () => {
    let ids = (manual: { [name: string]: number }) => toonsOf(manual).map(symbol => symbol.id).sort();
    expect(ids({ toon_cross_eye: 1, toon_star_eye: 1, toon_sweat_mark: 1, toon_anger_mark: 0.3 })).toEqual(['toon_anger', 'toon_star', 'toon_sweat']);
    expect(ids({ toon_cross_eye: 0, toon_none_eye: 1, happy: 1 })).toEqual([]);
    expect(ids(null)).toEqual([]);
  });

  it('漫符は重ねられ、顔全体や組み合わせを選び直すと消える', () => {
    let selected = toggleExpression(toggleExpression(['happy'], available, 'toon_sweat_mark'), available, 'toon_anger_mark');
    expect(selected).toEqual(['happy', 'toon_sweat_mark', 'toon_anger_mark']);
    expect(toggleExpression(selected, available, 'toon_sweat_mark')).toEqual(['happy', 'toon_anger_mark']);
    expect(toggleExpression(selected, available, 'sad')).toEqual(['sad']);
    let sour = listPresets(available).find(preset => preset.label === 'すっぱい');
    expect(togglePreset(selected, available, sour)).toEqual(sour.names);
  });

  it('組み合わせは、2Dの顔では全部使え、VRM では出ない', () => {
    let toon = listPresets(available).filter(preset => preset.toon);
    expect(toon.length).toBeGreaterThan(8);
    for (let preset of toon) for (let name of preset.names) expect(group(name)).withContext(name).toBeDefined();
    expect(listPresets([{ name: 'happy', group: 'face' }, { name: 'angry', group: 'face' }]).some(preset => preset.toon)).toBeFalse();
  });

  it('記号の目では自動のまばたきを止め、瞳に重ねるだけの目では止めない。顔の形は変えない', () => {
    expect(closesEyes(['toon_cross_eye'])).toBeTrue();
    expect(closesEyes(['toon_heart_eye', 'toon_sweat_mark'])).toBeFalse();
    expect(expressionShape({ toon_cross_eye: 1, toon_wave_mouth: 1 })).toEqual(emptyShape());
  });

  it('カメラのまばたき・口の動きがあっても、記号の目と漫符は消えない', () => {
    let motion = { blinkLeft: 1, blinkRight: 1, expressions: { aa: 1 } } as any as FaceMotion;
    let { manual } = mixTracked({ toon_star_eye: 1, toon_sweat_mark: 1 }, motion, hasPuppetShape, () => ({ blink: true, mouth: true }));
    expect(manual).toEqual({ toon_star_eye: 1, toon_sweat_mark: 1 });
  });

  it('出る瞬間は小さく始まって行き過ぎ、元の大きさに収まる。時刻 0 では動かない', () => {
    expect(popScale(0)).toBeLessThan(0.6);
    expect(popScale(0.1)).toBeCloseTo(1.18, 5);
    expect(popScale(0.239)).toBeCloseTo(1, 2);
    expect(popScale(NaN)).toBe(1);
    for (let symbol of TOON_SYMBOLS) expect(toonMotion(symbol.move, 0)).toEqual({ dx: 0, dy: 0, scale: 1, turn: 0, opacity: 1 });
  });

  it('PSD の専用の絵の名前から、役割と側が決まる', () => {
    expect(roleOf('eye_L__toon_cross')).toEqual({ role: 'eyeShape', side: 'L' });
    expect(roleOf('mouth__toon_wave')).toEqual({ role: 'mouthShape', side: '' });
    expect(roleOf('mark__toon_sweat')).toEqual({ role: 'hat', side: '' });
  });
});
