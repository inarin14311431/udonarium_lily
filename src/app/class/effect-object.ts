import { SyncObject, SyncVar } from './core/synchronize-object/decorator';
import { TabletopObject } from './tabletop-object';

// 盤面に置くエフェクト(残るもの)。地形と同じく卓の子として同期され、ルームの保存に入る。
// 1回で消えるエフェクトは、このオブジェクトを作らず、各自のブラウザで再生する(effect-launch.ts)。
@SyncObject('effect-object')
export class EffectObject extends TabletopObject {
  @SyncVar() effectIdentifier: string = '';
  @SyncVar() isLocked: boolean = false;
  @SyncVar() size: number = 1;          // 大きさ(マス)
  @SyncVar() lift: number = 0;          // 地面からの高さ(px。マスの幅は50)。頭の上に出す演出など
  @SyncVar() rotate: number = 0;        // 床に貼るときの向き
  @SyncVar() startedAt: number = 0;     // 再生を始めた時刻(ミリ秒)。やり直すと更新する
  // コマに付けるとき。保存すると id が変わるので、名前も覚えておく
  @SyncVar() targetIdentifier: string = '';
  @SyncVar() targetName: string = '';

  static create(effectIdentifier: string, size: number, identifier?: string): EffectObject {
    let object = identifier ? new EffectObject(identifier) : new EffectObject();
    object.createDataElements();
    object.effectIdentifier = effectIdentifier;
    object.size = size;
    object.startedAt = Date.now();
    object.initialize();
    return object;
  }
}
