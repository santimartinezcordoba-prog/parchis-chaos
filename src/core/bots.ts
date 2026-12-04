import { COMMON_LENGTH, FINISH_PROGRESS, positionForProgress, type CommonTile } from './board';
import { currentPlayer, occupantAt } from './movement';
import { legalActions } from './rules';
import type { Action, GameState, MoveChoice, Progress } from './types';

export function progressScore(progress: Progress): number {
  return progress === 'HOME' ? 0 : progress === 'FINISH' ? FINISH_PROGRESS + 1 : progress + 1;
}

function exposedToRival(state: GameState, point: CommonTile): boolean {
  const player = currentPlayer(state);
  return state.players.some(({ seat, pieces }) => seat !== player.seat && pieces.some(({ owner, progress }) => {
    if (typeof progress !== 'number' || progress >= COMMON_LENGTH) return false;
    for (let hop = 1; hop <= 6 && progress + hop < COMMON_LENGTH; hop += 1) {
      if (positionForProgress(owner, progress + hop) === point) return true;
    }
    return false;
  }));
}

function scoreMove(state: GameState, choice: MoveChoice): number {
  const player = currentPlayer(state);
  const piece = player.pieces.find(({ id }) => id === choice.pieceId)!;
  const gain = progressScore(choice.to) - progressScore(piece.progress);
  if (choice.to === 'FINISH') return 1000 + gain;

  let score = gain + (piece.progress === 'HOME' ? 30 : 0);
  const destination = positionForProgress(piece.owner, choice.to);
  if (destination.zone !== 'common') return score;
  if (destination.kind === 'safe') return score + 15;
  if (destination.kind === 'box' && player.inventory === null) score += 10;
  if (destination.kind === 'bomb') score -= 25;
  if (destination.kind === 'trap') score -= 20;
  const occupant = occupantAt(state, destination);
  if (occupant && occupant.owner !== piece.owner) score += 80;
  if (exposedToRival(state, destination)) score -= 15;
  return score;
}

export function chooseBotAction(state: GameState): Action | undefined {
  const actions = legalActions(state);
  if (state.phase === 'FINISHED') return undefined;
  if (state.phase === 'PRE_ROLL') {
    const actionsWithItem = actions.filter((action) => action.type === 'USE_ITEM');
    if (currentPlayer(state).inventory === 'SHIELD') {
      const pieces = currentPlayer(state).pieces;
      return actionsWithItem.filter((action) => action.item === 'SHIELD')
        .sort((a, b) => progressScore(pieces.find(({ id }) => id === b.pieceId)!.progress)
          - progressScore(pieces.find(({ id }) => id === a.pieceId)!.progress))[0] ?? actions[0];
    }
    return actionsWithItem[0] ?? actions[0];
  }

  let best = state.legalChoices[0]!;
  let score = scoreMove(state, best);
  for (const choice of state.legalChoices.slice(1)) {
    const candidate = scoreMove(state, choice);
    if (candidate > score) {
      best = choice;
      score = candidate;
    }
  }
  return { type: 'MOVE', actor: state.currentSeat, pieceId: best.pieceId };
}
