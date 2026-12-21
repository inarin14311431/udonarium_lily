import { parseManifest } from './puppet-manifest';
import { BodyTurnField, BodyTurnData, parseBodyTurn, turnAmount, turnStrength } from './puppet-bodyturn';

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

describe('体を回した絵の対応点(E30)', () => {
  it('正しい形式を読み、壊れた点は理由つきで使わない', () => {
    let ok = parseBodyTurn(source());
    expect(ok.data.points.length).toBe(4);
    expect(ok.data.degrees).toBe(12);
    let bad = parseBodyTurn(source({ points: [...source().points, { id: 'a', at: [0, 0], turn_R: [1, 1] }, { id: 'e', at: [1, 1] }, { id: 'f', at: [0, 0], turn_R: [900, 900] }, { id: 'g', at: 'x' }] }));
    expect(bad.data.points.length).toBe(4);
    expect(bad.warnings.length).toBe(4);
    expect(parseBodyTurn({ ...source(), format: 'x' }).data).toBeNull();
    expect(parseBodyTurn({ ...source(), version: 2 }).data).toBeNull();
    expect(parseBodyTurn({ ...source(), points: source().points.slice(0, 2) }).data).toBeNull();
    expect(parseBodyTurn(null).data).toBeNull();
    expect(parseBodyTurn(source({ turn_degrees: 99 })).data.degrees).toBe(12);
  });

  it('点の上では、指定の位置に合い、遠くでは動かない', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data);
    let out = [0, 0];
    field.add('R', true, 1000, 900, 1, out);
    expect(out[0]).toBeCloseTo(30, 0);
    expect(out[1]).toBeCloseTo(2, 0);
    let far = [0, 0];
    field.add('R', true, 1000, 1700, 1, far); // 点から遠い(スカートなど)
    expect(far).toEqual([0, 0]);
    let half = [0, 0];
    field.add('R', true, 1000, 900, 0.5, half);
    expect(half[0]).toBeCloseTo(15, 0);
  });

  it('逆の場は、回した絵を正面の位置へ戻し、順の場と打ち消し合う', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data);
    for (let [x, y] of [[1000, 900], [1050, 950], [950, 1050]]) {
      let forward = [0, 0];
      field.add('R', true, x, y, 1, forward);
      let back = [0, 0];
      field.add('R', false, x + forward[0], y + forward[1], 1, back);
      expect(Math.hypot(forward[0] + back[0], forward[1] + back[1])).withContext(`${x},${y}`).toBeLessThan(6);
    }
  });

  it('片方の向きだけの点でも使え、無い向きは使えない', () => {
    let data = parseBodyTurn(source({ points: source().points.map(point => ({ id: point.id, at: point.at, turn_R: point.turn_R })) })).data;
    let field = new BodyTurnField(data);
    expect(field.has('R')).toBeTrue();
    expect(field.has('L')).toBeFalse();
    let out = [0, 0];
    field.add('L', true, 1000, 900, 1, out);
    expect(out).toEqual([0, 0]);
  });

  it('絵の大きさが違っても、比で合わせる', () => {
    let field = new BodyTurnField(parseBodyTurn(source()).data, 0.5);
    let out = [0, 0];
    field.add('R', true, 500, 450, 1, out);
    expect(out[0]).toBeCloseTo(15, 0);
  });

  it('ひねりから、向きと量・混ぜる濃さを決める', () => {
    expect(turnAmount(6, 12)).toEqual({ direction: 'R', amount: 0.5 });
    expect(turnAmount(-18, 12)).toEqual({ direction: 'L', amount: 1 });
    expect(turnAmount(NaN, 12).amount).toBe(0);
    expect(turnStrength(0.2)).toBe(0);
    expect(turnStrength(1)).toBe(1);
    expect(turnStrength(0.5)).toBeGreaterThan(0);
    expect(turnStrength(0.5)).toBeLessThan(1);
  });

  it('manifest の body_turn から読める', () => {
    let manifest = parseManifest({ parts: [{ id: 'garment_chest__turn_R', role: 'body', hidden: true, replace_ids: ['garment_body'] }], body_turn: source() });
    expect(manifest.bodyTurn.points.length).toBe(4);
    expect(manifest.layers['garment_chest__turn_R'].replaces).toEqual(['garment_body']);
    expect(parseManifest({ parts: [] }).bodyTurn).toBeUndefined();
  });
});
