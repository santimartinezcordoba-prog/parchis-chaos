import { COMMON_LENGTH, commonProgress, positionForProgress, type CommonTile } from './board';
import { currentPlayer, occupantAt, pieceById, pointOf } from './movement';
import { progressScore, standings } from './standings';
import { choicesForRoll, legalActions } from './rules';
import type { Action, GameState, ItemAction, MoveChoice } from './types';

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

function itemScore(state: GameState, action: ItemAction): number {
  switch (action.item) {
    case 'SHIELD': return progressScore(pieceById(state, action.pieceId).progress);
    case 'PORTAL': return action.delta;
    case 'SWAP': {
      const own = pieceById(state, action.pieceId);
      const target = pointOf(pieceById(state, action.targetId));
      return target?.zone === 'common' ? commonProgress(own.owner, target.index) - Number(own.progress) : 0;
    }
    case 'SABOTAGE': return Number(standings(state).leader.seat === action.targetSeat);
    default: return 1;
  }
}

export function chooseBotAction(state: GameState): Action | undefined {
  const actor = state.currentSeat;
  if (state.phase === 'FINISHED') return undefined;
  if (state.phase === 'PRE_ROLL') {
    let best: Action = { type: 'ROLL', actor };
    let score = 0;
    for (const action of legalActions(state)) {
      if (action.type !== 'USE_ITEM') continue;
      const candidate = itemScore(state, action);
      if (candidate > score) {
        best = action;
        score = candidate;
      }
    }
    return best;
  }
  if (state.phase === 'ROLL_CHOICE') {
    const [first, second] = state.dieOptions!;
    const bestScore = (die: number) => Math.max(...choicesForRoll(state, die).map((choice) => scoreMove(state, choice)));
    return { type: 'CHOOSE_DIE', actor, index: bestScore(second) > bestScore(first) ? 1 : 0 };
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
