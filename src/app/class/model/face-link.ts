// 顔の動きの送受信。数値だけを一時的なイベントで送る(オブジェクト同期も保存もしない)。
// 映像や画像はここを通らない。1回分は 15 バイトの配列とキャラクターのID。
import { ObjectStore } from '../core/synchronize-object/object-store';
import { EventSystem } from '../core/system';
import { GameCharacter } from '../game-character';
import { PeerCursor } from '../peer-cursor';
import { FaceMotion, FaceMotionSource } from './face-motion';
import { myPlayerId } from './face-owner';

const EVENT = 'FACE_MOTION';
// 送る順番。変えるときは全員が同じ版を使う必要がある
const EXPRESSIONS = ['aa', 'ih', 'ou', 'ee', 'oh', 'brow_surprised', 'brow_angry', 'brow_sad'];
// 後から足した値。別の項目で送るので、前の版の人にも、いままでの動きは届く
const EXTRA = ['track_smile_L', 'track_smile_R', 'track_frown', 'track_wide'];
const ANGLES: (keyof FaceMotion)[] = ['eyeYaw', 'eyePitch', 'headYaw', 'headPitch', 'headRoll'];
const ANGLE_LIMIT = 45; // 度
const SIZE = 2 + EXPRESSIONS.length + ANGLES.length;

export function encodeMotion(motion: FaceMotion): Uint8Array {
  let ratio = (value: number) => Math.round(Math.min(1, Math.max(0, value || 0)) * 255);
  // 0度が 127 にぴったり対応するように、254 段階にする
  let angle = (value: number) => 127 + Math.round(Math.min(1, Math.max(-1, (value || 0) / ANGLE_LIMIT)) * 127);
  return Uint8Array.from([
    ratio(motion.blinkLeft),
    ratio(motion.blinkRight),
    ...EXPRESSIONS.map(name => ratio(motion.expressions[name])),
    ...ANGLES.map(key => angle(motion[key] as number)),
  ]);
}

export function encodeExtra(motion: FaceMotion): Uint8Array {
  return Uint8Array.from(EXTRA.map(name => Math.round(Math.min(1, Math.max(0, motion.expressions[name] || 0)) * 255)));
}

export function decodeMotion(data: Uint8Array, extra: Uint8Array = null): FaceMotion {
  if (!data || data.length !== SIZE) return null;
  let motion: FaceMotion = {
    blinkLeft: data[0] / 255, blinkRight: data[1] / 255, expressions: {},
    eyeYaw: 0, eyePitch: 0, headYaw: 0, headPitch: 0, headRoll: 0,
  };
  EXPRESSIONS.forEach((name, index) => motion.expressions[name] = data[2 + index] / 255);
  if (extra?.length === EXTRA.length) EXTRA.forEach((name, index) => motion.expressions[name] = extra[index] / 255);
  ANGLES.forEach((key, index) => (motion as any)[key] = (data[2 + EXPRESSIONS.length + index] - 127) / 127 * ANGLE_LIMIT);
  return motion;
}

export class FaceLink {
  static send(characterIdentifier: string, motion: FaceMotion) {
    EventSystem.call(EVENT, { id: characterIdentifier, v: encodeMotion(motion), e: encodeExtra(motion) });
  }

  // 持ち主から届いたものだけを使う
  static listen() {
    EventSystem.register(FaceLink).on<{ id: string, v: Uint8Array, e?: Uint8Array }>(EVENT, event => {
      let character = ObjectStore.instance.get(event.data?.id);
      if (!(character instanceof GameCharacter) || !character.ownerId) return;
      let sender = event.isSendFromSelf ? myPlayerId() : PeerCursor.findByPeerId(event.sendFrom)?.playerId;
      if (sender !== character.ownerId) return;
      let motion = decodeMotion(event.data.v, event.data.e);
      if (!motion) return;
      FaceMotionSource.set(character.identifier, motion);
      EventSystem.trigger('FIGURE_LIVE', { id: character.identifier }); // コマの首振り
    });
  }
}
