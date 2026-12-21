import { parseManifest } from './puppet-manifest';
import { BodyTurnField, parseBodyTurn, turnBracket, turnStrength } from './puppet-bodyturn';

// version 1(12°の1段階)
const source = (extra: any = {}) => ({
  format: 'p2d-body-turn', version: 1, canvas: [2048, 2048], turn_degrees: 12,
  points: [
    { id: 'a', at: [1000, 900], turn_R: [1030, 902], turn_L: [970, 902] },
    { id: 'b', at: [1100, 1000], turn_R: [1120, 1000], turn_L: [1080, 1000] },
    { id: 'c', at: [900, 1000], turn_R: [940, 1000], turn_L: [860, 1000] },
    { id: 'd', at: [1000, 1100], turn_R: [1010, 1100], turn_L: [990, 1100] },
  ],
  ...extra,
});

// version 2(12・24・36°。点 d は 36° で隠れる)
const staged = (extra: any = {}) => ({
  format: 'p2d-body-turn', version: 2, canvas: [2048, 2048], stages: [12, 24, 36],
  points: [
    { id: 'a', at: [1000, 900], turn_R: { '12': [1030, 902], '24': [1055, 905], '36': [1070, 908] } },
    { id: 'b', at: [1100, 1000], turn_R: { '12': [1120, 1000], '24': [1130, 1000], '36': [1135, 1000] } },
    { id: 'c', at: [900, 1000], turn_R: { '12': [940, 1000], '24': [970, 1000], '36': [995, 1000] } },
    { id: 'd', at: [1000, 1100], turn_R: { '12': [1010, 1100], '24': [1015, 1100], '36': null } },
    { id: 'e', at: [1000, 1000], turn_R: { '12': [1020, 1000], '24': [1040, 1000], '36': [1055, 1000] } },
  ],
  ...extra,
});

describe('体を回した絵の対応点(E30)', () => {
  it('正しい形式を読み、壊れた点は理由つきで使わない', () => {
    let ok = parseBodyTurn(source());
    expect(ok.data.points.length).toBe(4);
    expect(ok.data.stages).toEqual([12]);
    expect(ok.data.points[0].turn_R).toEqual({ '12': [1030, 902] });
    let bad = parseBodyTurn(source({ points: [...source().points, { id: 'a', at: [0, 0], turn_R: [1, 1] }, { id: 'e', at: [1, 1] }, { id: 'f', at: [0, 0], turn_R: [900, 900] }, { id: 'g', at: 'x' }] }));
    expect(bad.data.points.length).toBe(4);
    expect(bad.warnings.length).toBe(4);
    expect(parseBodyTurn({ ...source(), format: 'x' }).data).toBeNull();
    expect(parseBodyTurn({ ...source(), version: 3 }).data).toBeNull();
    expect(parseBodyTurn({ ...source(), points: source().points.slice(0, 2) }).data).toBeNull();
    expect(parseBodyTurn(null).data).toBeNull();
    expect(parseBodyTurn(source({ turn_degrees: 99 })).data.stages).toEqual([12]);
  });

  it('version 2 の段階と、隠れた点(null)を読む', () => {
    let data = parseBodyTurn(staged()).data;
    expect(data.stages).toEqual([12, 24, 36]);
    expect(data.points[3].turn_R['36']).toBeNull();
    // いったん隠れたら、それ以降も隠れる
    let again = parseBodyTurn(staged({ points: [...staged().points.slice(0, 4), { id: 'e', at: [1000, 1000], turn_R: { '12': [1020, 1000], '24': null, '36': [1055, 1000] } }] })).data;
    expect(again.points[4].turn_R['36']).toBeNull();
    expect(parseBodyTurn(staged({ stages: [24, 12] })).data).toBeNull();
    expect(parseBodyTurn(staged({ stages: [] })).data).toBeNull();
    expect(parseBodyTurn(staged({ stages: [12, 200] })).data).toBeNull();
    // 段階の間の動きが大きすぎる点は使わない
    let far = parseBodyTurn(staged({ points: [...staged().points, { id: 'z', at: [1000, 1000], turn_R: { '12': [1020, 1000], '24': [1500, 1000], '36': [1520, 1000] } }] }));
    expect(far.data.points.length).toBe(5);
    expect(far.warnings.length).toBe(1);
  });

  it('点の上では、指定の位置に合い、遠くでは動かない', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data);
    let out = [0, 0];
    field.add('R', 0, 12, 1000, 900, 1, out);
    expect(out[0]).toBeCloseTo(30, 0);
    expect(out[1]).toBeCloseTo(2, 0);
    let far = [0, 0];
    field.add('R', 0, 12, 1000, 1700, 1, far); // 点から遠い(スカートなど)
    expect(far).toEqual([0, 0]);
    let half = [0, 0];
    field.add('R', 0, 12, 1000, 900, 0.5, half);
    expect(half[0]).toBeCloseTo(15, 0);
  });

  it('逆の場は、回した絵を正面の位置へ戻し、順の場と打ち消し合う', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data);
    for (let [x, y] of [[1000, 900], [1050, 950], [950, 1050]]) {
      let forward = [0, 0];
      field.add('R', 0, 12, x, y, 1, forward);
      let back = [0, 0];
      field.add('R', 12, 0, x + forward[0], y + forward[1], 1, back);
      expect(Math.hypot(forward[0] + back[0], forward[1] + back[1])).withContext(`${x},${y}`).toBeLessThan(6);
    }
  });

  it('段階の間も動かせ、隠れた点は、その段階を含む組で使わない', () => {
    let field = new BodyTurnField(parseBodyTurn(staged()).data);
    expect(field.stagesOf('R')).toEqual([12, 24, 36]);
    expect(field.stagesOf('L')).toEqual([]);
    expect(field.highest('R')).toBe(36);
    let out = [0, 0];
    field.add('R', 12, 24, 1030, 902, 1, out); // 点 a: 12° の位置 → 24° の位置
    expect(out[0]).toBeCloseTo(25, 0);
    expect(out[1]).toBeCloseTo(3, 0);
    let skip = [0, 0];
    field.add('R', 12, 36, 1030, 902, 1, skip); // 12° → 36°(隣でなくても動かせる)
    expect(skip[0]).toBeCloseTo(40, 0);
    let top = [0, 0];
    field.add('R', 24, 36, 1015, 1100, 1, top); // 点 d は 36° で隠れているので、a・b・c・e の 4 点で動かす(遠くなので弱い)
    expect(top[0]).toBeGreaterThan(0);
  });

  it('見えている点が 3 つ未満の段階は、使えない', () => {
    let data = parseBodyTurn(staged({ points: staged().points.map((point, index) => index < 2 ? point : { ...point, turn_R: { ...point.turn_R, '36': null } }) })).data;
    let field = new BodyTurnField(data);
    expect(field.stagesOf('R')).toEqual([12, 24]);
    let out = [0, 0];
    field.add('R', 12, 36, 1000, 900, 1, out);
    expect(out).toEqual([0, 0]);
  });

  it('片方の向きだけの点でも使え、無い向きは使えない', () => {
    let data = parseBodyTurn(source({ points: source().points.map(point => ({ id: point.id, at: point.at, turn_R: point.turn_R })) })).data;
    let field = new BodyTurnField(data);
    expect(field.has('R')).toBeTrue();
    expect(field.has('L')).toBeFalse();
    let out = [0, 0];
    field.add('L', 0, 12, 1000, 900, 1, out);
    expect(out).toEqual([0, 0]);
  });

  it('絵の大きさが違っても、比で合わせる', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data, 0.5);
    let out = [0, 0];
    field.add('R', 0, 12, 500, 450, 1, out);
    expect(out[0]).toBeCloseTo(15, 0);
  });

  it('ひねりから、使う絵の組と進み具合を決める', () => {
    expect(turnBracket(6, [0, 12, 24])).toEqual({ from: 0, to: 12, amount: 0.5 });
    expect(turnBracket(-18, [0, 12, 24])).toEqual({ from: 12, to: 24, amount: 0.5 });
    expect(turnBracket(12, [0, 12, 24])).toEqual({ from: 12, to: 24, amount: 0 });
    expect(turnBracket(30, [0, 12, 24])).toEqual({ from: 24, to: undefined, amount: 0 });
    expect(turnBracket(10, [0, 24])).toEqual({ from: 0, to: 24, amount: 10 / 24 });
    expect(turnStrength(0.2)).toBe(0);
    expect(turnStrength(1)).toBe(1);
    expect(turnStrength(0.5)).toBeGreaterThan(0);
    expect(turnStrength(0.5)).toBeLessThan(1);
    // 幅を狭くすると、中間のごく近くだけで切り替わる
    expect(turnStrength(0.4, 0.1)).toBe(0);
    expect(turnStrength(0.6, 0.1)).toBe(1);
    expect(turnStrength(0.5, 0.1)).toBeCloseTo(0.5, 5);
  });

  it('manifest の body_turn と、回した絵の項目を読める', () => {
    let manifest = parseManifest({ parts: [
      { id: 'garment_chest__turn_R', role: 'body', hidden: true, replace_ids: ['garment_body'] },
      { id: 'arm_upper_L__turn_R48', role: 'body', hidden: true, replace_ids: ['arm_upper_L'], turn: { direction: 'R', degrees: 48 }, full_replace: true, draw_above: 'garment_chest__turn_R48' },
      { id: 'arm_upper_R__turn_R48', turn: { direction: 'X', degrees: 'a' }, draw_below: 'garment_chest__turn_R48' },
    ], body_turn: source() });
    expect(manifest.bodyTurn.points.length).toBe(4);
    expect(manifest.layers['garment_chest__turn_R'].replaces).toEqual(['garment_body']);
    expect(manifest.layers['garment_chest__turn_R'].turn).toBeUndefined();
    let arm = manifest.layers['arm_upper_L__turn_R48'];
    expect(arm.turn).toEqual({ direction: 'R', degrees: 48 });
    expect(arm.fullReplace).toBeTrue();
    expect(arm.drawAbove).toBe('garment_chest__turn_R48');
    let broken = manifest.layers['arm_upper_R__turn_R48'];
    expect(broken.turn).toBeUndefined();
    expect(broken.drawBelow).toBe('garment_chest__turn_R48');
    expect(parseManifest({ parts: [] }).bodyTurn).toBeUndefined();
  });
});
