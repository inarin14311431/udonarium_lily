// 「うなずく」「首を振る」。首の角度に短い動きを足すだけなので、VRM でも 2Dの顔でも同じように効く。
// どのキャラクターが始めたかだけを、一時的なイベントで送る。
import { ObjectStore } from '../core/synchronize-object/object-store';
import { EventSystem } from '../core/system';
import { GameCharacter } from '../game-character';
import { PeerCursor } from '../peer-cursor';
import { FaceMotion } from './face-motion';
import { myPlayerId } from './face-owner';

export interface HeadGesture {
  id: string;
  label: string; // ボタンの文字と、発言の「@名前」
  seconds: number;
  offset: (t: number) => { yaw: number, pitch: number }; // t は始めてからの秒
}

export const HEAD_GESTURES: HeadGesture[] = [
  // 2回うなずく
  { id: 'nod', label: 'うなずく', seconds: 1.2, offset: t => ({ yaw: 0, pitch: 18 * Math.pow(Math.sin(Math.PI * t / 0.6), 2) }) },
  // 左右に2往復半。始めと終わりは小さく
  { id: 'shake', label: '首を振る', seconds: 1.4, offset: t => ({ yaw: 24 * Math.sin(2 * Math.PI * t / 0.56) * Math.sin(Math.PI * t / 1.4), pitch: 0 }) },
];

const EVENT = 'CHARACTER_HEAD';

export class HeadGestures {
  private static playing: Map<string, { gesture: HeadGesture, startedAt: number }> = new Map();

  static send(characterIdentifier: string, gesture: string) {
    EventSystem.call(EVENT, { id: characterIdentifier, gesture: gesture });
  }

  // 持ち主がいるキャラクターは、持ち主から届いたものだけを使う
  static listen() {
    EventSystem.register(HeadGestures).on<{ id: string, gesture: string }>(EVENT, event => {
      let character = ObjectStore.instance.get(event.data?.id);
      if (!(character instanceof GameCharacter)) return;
      if (character.ownerId) {
        let sender = event.isSendFromSelf ? myPlayerId() : PeerCursor.findByPeerId(event.sendFrom)?.playerId;
        if (sender !== character.ownerId) return;
      }
      let gesture = HEAD_GESTURES.find(item => item.id === event.data.gesture);
      if (gesture) HeadGestures.playing.set(character.identifier, { gesture: gesture, startedAt: performance.now() });
    });
  }

  // 出している最中なら、首の角度に動きを足した値を返す(元の値は変えない)
  static apply(characterIdentifier: string, motion: FaceMotion): FaceMotion {
    let item = HeadGestures.playing.get(characterIdentifier);
    if (!item) return motion;
    let t = (performance.now() - item.startedAt) / 1000;
    if (item.gesture.seconds <= t) {
      HeadGestures.playing.delete(characterIdentifier);
      return motion;
    }
    let { yaw, pitch } = item.gesture.offset(t);
    return { ...motion, headYaw: motion.headYaw + yaw, headPitch: motion.headPitch + pitch };
  }
}
