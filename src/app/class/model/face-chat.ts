import { GameCharacter } from '../game-character';
import { listExpressions, parseSelection, toggleExpression } from './face-expression';
import { canControlFace } from './face-owner';
import { ModelStore } from './model-store';

// 発言の末尾の「@表情名」で顔ウィンドウの表情を切り替える(「@neutral」で解除)。
// 送る人のブラウザでモデルが読み込まれていないと名前が分からないので、その場合は何もしない。
export function applyFaceCommand(character: GameCharacter, command: string): boolean {
  if (!character.modelIdentifier || !canControlFace(character)) return false;
  let record = ModelStore.instance.peek(character.modelIdentifier);
  if (!record) return false;

  let word = command.toLowerCase();
  if (word === 'neutral') {
    character.faceExpression = '';
    return true;
  }
  let available = listExpressions(record.model.vrm.expressionManager?.expressions || []);
  let found = available.find(info => info.name.toLowerCase() === word);
  if (!found) return false;

  let selected = parseSelection(character.faceExpression);
  if (!selected.includes(found.name)) {
    character.faceExpression = toggleExpression(selected, available, found.name).join(',');
  }
  return true;
}
