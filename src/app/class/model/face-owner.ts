// キャラクターの持ち主。接続の利用者ID(userId)はページを開くたびに変わるので、
// このブラウザに保存する専用のIDを持ち主の目印にする(認証ではなく、操作の取り違えを防ぐためのもの)。
import { ObjectStore } from '../core/synchronize-object/object-store';
import type { GameCharacter } from '../game-character';
import { PeerCursor } from '../peer-cursor';

const STORAGE = 'udonarium-player-id';
let playerId = '';

export function myPlayerId(): string {
  if (playerId) return playerId;
  try {
    playerId = window.localStorage.getItem(STORAGE) || '';
  } catch (e) {
    console.warn(e);
  }
  if (!playerId) {
    playerId = Array.from(crypto.getRandomValues(new Uint8Array(12)), value => value.toString(16).padStart(2, '0')).join('');
    try {
      window.localStorage.setItem(STORAGE, playerId);
    } catch (e) {
      console.warn(e); // 保存できないブラウザでは、開き直すと持ち主ではなくなる
    }
  }
  return playerId;
}

export function isMyCharacter(character: GameCharacter): boolean {
  return !!character?.ownerId && character.ownerId === myPlayerId();
}

// 表情を変えてよいか。持ち主がいなければ誰でもよい
export function canControlFace(character: GameCharacter): boolean {
  return !!character && (!character.ownerId || isMyCharacter(character));
}

// 接続中なら今のニックネーム、いなければ持ち主になったときの名前
export function ownerNameOf(character: GameCharacter): string {
  if (!character?.ownerId) return '';
  let cursor = ObjectStore.instance.getObjects<PeerCursor>(PeerCursor).find(other => other.playerId === character.ownerId);
  return cursor?.name || character.ownerName || '(名前なし)';
}

export function claimCharacter(character: GameCharacter) {
  character.ownerId = myPlayerId();
  character.ownerName = PeerCursor.myCursor?.name || '';
}

export function releaseCharacter(character: GameCharacter) {
  character.ownerId = '';
  character.ownerName = '';
}
