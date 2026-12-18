import { listPresets } from './face-expression';
import { emptyShape, expressionShape, puppetExpressions } from './puppet-expression';

describe('puppet-expression', () => {
  it('表情が無指定なら形は全部0(従来の描画と同じ)', () => {
    expect(expressionShape({})).toEqual(emptyShape());
    expect(expressionShape({}, {})).toEqual(emptyShape());
  });

  it('笑顔は口角が上がり、目が三日月になる', () => {
    let shape = expressionShape({ happy: 1 });
    expect(shape.corner).toBeGreaterThan(0);
    expect(shape.arcL).toBeGreaterThan(0);
    expect(shape.arcR).toBeGreaterThan(0);
  });

  it('怒りと悲しみで眉の角度が逆になる', () => {
    expect(expressionShape({ angry: 1 }).browAngle).toBeGreaterThan(0);
    expect(expressionShape({ sad: 1 }).browAngle).toBeLessThan(0);
  });

  it('照れは頬の赤みが一番強い', () => {
    expect(expressionShape({ shy: 1 }).blush).toBe(1);
    expect(expressionShape({ happy: 1 }).blush).toBeLessThan(1);
  });

  it('強さで量が変わり、上限を超えない', () => {
    expect(expressionShape({ happy: 0.5 }).corner).toBeCloseTo(expressionShape({ happy: 1 }).corner / 2);
    expect(expressionShape({ happy: 1, happy_mouth: 1 }).corner).toBeLessThanOrEqual(1);
  });

  it('ウインクは片目だけ閉じる', () => {
    let shape = expressionShape({ blink_smile_L: 1 });
    expect(shape.closeL + shape.closeR).toBe(1);
  });

  it('カメラの眉は角度だけ重なり、手動の眉があれば使わない', () => {
    expect(expressionShape({}, { brow_angry: 1 }).browAngle).toBeGreaterThan(0);
    expect(expressionShape({ brow_sad: 1 }, { brow_angry: 1 }).browAngle).toBeLessThan(0);
  });

  it('強さが NaN や無限大でも形が壊れない', () => {
    expect(expressionShape({ happy: NaN })).toEqual(emptyShape());
    expect(expressionShape({ happy: Infinity })).toEqual(emptyShape());
    expect(expressionShape({}, { brow_angry: NaN })).toEqual(emptyShape());
    let shape = expressionShape({ happy: 1, sad: NaN });
    expect(Number.isFinite(shape.corner)).toBeTrue();
    expect(shape.corner).toBeGreaterThan(0);
  });

  it('プリセットが全部ボタンに出る', () => {
    let labels = listPresets(puppetExpressions()).map(preset => preset.label);
    for (let label of ['笑顔', '満面の笑み', 'ウインク', '怒り', '悲しみ', '驚き', '穏やか', '照れ', '眠い', '困り顔', 'むすっ', 'への字', '困り顔(口を閉じる)', '目を閉じる']) {
      expect(labels).toContain(label);
    }
  });

  it('への字・困り口は口を閉じたまま、山と波を付ける', () => {
    let frown = expressionShape({ frown_mouth: 1 }), troubled = expressionShape({ troubled_mouth: 1 });
    expect(frown.peak).toBe(1);
    expect(frown.corner).toBeLessThan(0);
    expect(frown.mouthOpen).toBe(0);
    expect(troubled.wave).toBe(1);
    expect(troubled.mouthOpen).toBe(0);
    expect(emptyShape().peak).toBe(0);
    expect(emptyShape().wave).toBe(0);
  });

  it('ニヒルな笑みは、本人の左なら向かって右の口角だけ上げる', () => {
    expect(expressionShape({ smirk_mouth_L: 1 }).side).toBe(1);
    expect(expressionShape({ smirk_mouth_R: 1 }).side).toBe(-1);
    expect(expressionShape({ smirk_mouth_L: 1 }).mouthOpen).toBe(0);
    expect(emptyShape().side).toBe(0);
  });
});
