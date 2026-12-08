// ポーズの送受信。始めた・やめたことだけを一時的なイベントで送る(オブジェクト同期も保存もしない)。
// 時計は人によって違うので、受け取った時刻から再生する。
import { ObjectStore } from '../core/synchronize-object/object-store';
import { EventSystem } from '../core/system';
import { GameCharacter } from '../game-character';
import { PeerCursor } from '../peer-cursor';
import { ActionSource } from './action';
import { myPlayerId } from './face-owner';
import { PoseSource } from './pose';

const EVENT = 'CHARACTER_POSE';

export class PoseLink {
  // pose が空ならやめる
  static send(characterIdentifier: string, pose: string) {
    EventSystem.call(EVENT, { id: characterIdentifier, pose: pose });
  }

  // 持ち主がいるキャラクターは、持ち主から届いたものだけを使う
  static listen() {
    EventSystem.register(PoseLink).on<{ id: string, pose: string }>(EVENT, event => {
      let character = ObjectStore.instance.get(event.data?.id);
      if (!(character instanceof GameCharacter)) return;
      if (character.ownerId) {
        let sender = event.isSendFromSelf ? myPlayerId() : PeerCursor.findByPeerId(event.sendFrom)?.playerId;
        if (sender !== character.ownerId) return;
      }
      if (event.data.pose) {
        ActionSource.stop(character.identifier);
        PoseSource.start(character.identifier, event.data.pose);
      } else {
        PoseSource.stop(character.identifier);
      }
      EventSystem.trigger('FIGURE_LIVE', { id: character.identifier });
    });
  }
}
