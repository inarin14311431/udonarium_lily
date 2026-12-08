// アクションの送受信。どのキャラクターが何を始めた・やめたかだけを一時的なイベントで送る。
import { ObjectStore } from '../core/synchronize-object/object-store';
import { EventSystem } from '../core/system';
import { GameCharacter } from '../game-character';
import { PeerCursor } from '../peer-cursor';
import { ActionCatalog, ActionSource } from './action';
import { myPlayerId } from './face-owner';
import { PoseSource } from './pose';

const EVENT = 'CHARACTER_ACTION';

export class ActionLink {
  // action が空ならやめる
  static send(characterIdentifier: string, action: string) {
    EventSystem.call(EVENT, { id: characterIdentifier, action: action });
  }

  // 持ち主がいるキャラクターは、持ち主から届いたものだけを使う
  static listen() {
    EventSystem.register(ActionLink).on<{ id: string, action: string }>(EVENT, event => {
      let character = ObjectStore.instance.get(event.data?.id);
      if (!(character instanceof GameCharacter)) return;
      if (character.ownerId) {
        let sender = event.isSendFromSelf ? myPlayerId() : PeerCursor.findByPeerId(event.sendFrom)?.playerId;
        if (sender !== character.ownerId) return;
      }
      if (event.data.action) {
        if (!ActionCatalog.instance.availableFor(character.modelIdentifier).some(entry => entry.id === event.data.action)) return;
        PoseSource.stop(character.identifier);
        ActionSource.start(character.identifier, event.data.action);
      } else {
        ActionSource.stop(character.identifier);
      }
      EventSystem.trigger('FIGURE_LIVE', { id: character.identifier });
    });
  }
}
