import { GameCharacter } from '../game-character';
import { ActionCatalog } from './action';
import { ActionLink } from './action-link';
import { ModelCatalog } from './model-catalog';
import { gesturesFor, HeadGestures } from './head-gesture';
import { expressionLabel, listExpressions, parseSelection, toggleExpression } from './face-expression';
import { canControlFace } from './face-owner';
import { ModelStore } from './model-store';
import { puppetExpressions } from './puppet-expression';

// 発言の末尾の「@表情名」で顔ウィンドウの表情を切り替え、「@アクション名」でアクションを出す(「@neutral」で解除)。
// 表情は、送る人のブラウザでモデルが読み込まれていないと名前が分からないので、その場合は何もしない。
export function applyFaceCommand(character: GameCharacter, command: string): boolean {
  // 「@うなずく」「@首を振る」は、VRM でも 2Dの顔でも使える
  let gesture = gesturesFor(character).find(item => item.label === command || item.id === command.toLowerCase());
  if (gesture && (character.modelIdentifier || character.faceIdentifier) && canControlFace(character)) {
    HeadGestures.send(character.identifier, gesture.id);
    return true;
  }
  if (ModelCatalog.instance.isProp(character.modelIdentifier) || !canControlFace(character)) return false;
  let word = command.toLowerCase();
  // 2Dの顔は、表情名でも日本語の呼び名(@照れ など)でも切り替えられる
  if (character.faceIdentifier) {
    if (word === 'neutral') {
      character.faceExpression = '';
      return true;
    }
    let available = puppetExpressions();
    let found = available.find(info => info.name.toLowerCase() === word || expressionLabel(info.name) === command);
    if (!found) return false;
    let selected = parseSelection(character.faceExpression);
    if (!selected.includes(found.name)) {
      character.faceExpression = toggleExpression(selected, available, found.name).join(',');
    }
    return true;
  }
  if (!character.modelIdentifier) return false;

  let actions = ActionCatalog.instance.availableFor(character.modelIdentifier);
  let action = actions.find(entry => entry.label.toLowerCase() === word);
  if (action) {
    ActionLink.send(character.identifier, action.id);
    return true;
  }
  if (word === 'neutral') {
    character.faceExpression = '';
    ActionLink.send(character.identifier, '');
    return true;
  }
  // 英語の id は表情名と重なることがある(badge など)ので、表情を先に調べる
  if (applyExpression(character, word)) return true;
  action = actions.find(entry => entry.id.toLowerCase() === word);
  if (action) ActionLink.send(character.identifier, action.id);
  return !!action;
}

function applyExpression(character: GameCharacter, word: string): boolean {
  let record = ModelStore.instance.peek(character.modelIdentifier);
  if (!record) return false;
  let available = listExpressions(record.model.vrm.expressionManager?.expressions || []);
  let found = available.find(info => info.name.toLowerCase() === word);
  if (!found) return false;

  let selected = parseSelection(character.faceExpression);
  if (!selected.includes(found.name)) {
    character.faceExpression = toggleExpression(selected, available, found.name).join(',');
  }
  return true;
}
