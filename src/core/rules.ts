import { BOARD_COLORS, FINISH_PROGRESS, positionForProgress } from './board';
import { rollDie } from './rng';
import {
  PIECE_SLOTS,
  type Action,
  type ActionResult,
  type GameState,
  type MoveChoice,
  type Piece,
  type Progress,
} from './types';

export function createGame(seed: number): GameState {
  const initialSeed = seed >>> 0;
  return {
    version: 1,
    seed: initialSeed,
    rngState: initialSeed,
    revision: 0,
    phase: 'PRE_ROLL',
    round: 1,
    currentSeat: 0,
    dice: null,
    legalChoices: [],
    players: BOARD_COLORS.map((color, seat) => ({
      color,
      seat,
      kind: 'human',
      pieces: PIECE_SLOTS.map((slot) => ({ id: `${color}:${slot}`, owner: color, slot, progress: 'HOME' })),
    })),
  };
}

function choicesForRoll(state: GameState, roll: number): MoveChoice[] {
  const playable = state.players[state.currentSeat]!;
  // During session 3, occupied nodes are unavailable. Capture and safe sharing come with session 4.
  const occupied = new Set(state.players.flatMap(({ pieces }) => pieces.flatMap((piece) =>
    typeof piece.progress === 'number' ? [positionForProgress(piece.owner, piece.progress)] : [],
  )));
  const choices: MoveChoice[] = [];

  for (const piece of playable.pieces) {
    if (piece.progress === 'FINISH') continue;
    if (piece.progress === 'HOME' && roll !== 5) continue;
    const target = piece.progress === 'HOME' ? 0 : piece.progress + roll;
    if (target > FINISH_PROGRESS) continue;
    if (occupied.has(positionForProgress(piece.owner, target))) continue;
    choices.push({ pieceId: piece.id, to: target === FINISH_PROGRESS ? 'FINISH' : target });
  }

  return choices;
}

export function legalActions(state: GameState): readonly Action[] {
  const actor = state.currentSeat;
  if (state.phase === 'PRE_ROLL') return [{ type: 'ROLL', actor }];
  return state.legalChoices.map(({ pieceId }) => ({ type: 'MOVE', actor, pieceId }));
}

function endTurn(state: GameState): GameState {
  const currentSeat = (state.currentSeat + 1) % state.players.length;
  return {
    ...state,
    currentSeat,
    round: state.round + (currentSeat === 0 ? 1 : 0),
    phase: 'PRE_ROLL',
    dice: null,
    legalChoices: [],
  };
}

function pathForMove(from: Progress, to: MoveChoice['to']): readonly Progress[] {
  const start = typeof from === 'number' ? from : -1;
  const end = to === 'FINISH' ? FINISH_PROGRESS : to;
  return Array.from({ length: end - start }, (_, index) => {
    const progress = start + index + 1;
    return progress === FINISH_PROGRESS ? 'FINISH' : progress;
  });
}

export function applyAction(state: GameState, action: Action): ActionResult {
  if (action.actor !== state.currentSeat) return { ok: false, reason: 'wrong-actor' };
  const revision = state.revision + 1;

  if (action.type === 'ROLL') {
    if (state.phase !== 'PRE_ROLL') return { ok: false, reason: 'wrong-phase' };
    const draw = rollDie(state.rngState);
    const legalChoices = choicesForRoll(state, draw.value);
    const rolled: GameState = { ...state, revision, rngState: draw.state, dice: draw.value };
    return {
      ok: true,
      state: legalChoices.length ? { ...rolled, phase: 'SELECT_MOVE', legalChoices } : endTurn(rolled),
      events: [{ type: 'DICE_ROLLED', seat: action.actor, value: draw.value }],
    };
  }

  if (state.phase !== 'SELECT_MOVE') return { ok: false, reason: 'wrong-phase' };
  const player = state.players[state.currentSeat]!;
  const choice = state.legalChoices.find(({ pieceId }) => pieceId === action.pieceId);
  const piece = player.pieces.find(({ id }) => id === action.pieceId);
  if (!choice || !piece) return { ok: false, reason: 'illegal-move' };

  const moved: Piece = { ...piece, progress: choice.to };
  const players = state.players.map((candidate) => candidate.seat === action.actor
    ? { ...candidate, pieces: candidate.pieces.map((entry) => entry.id === piece.id ? moved : entry) }
    : candidate);

  return {
    ok: true,
    state: endTurn({ ...state, revision, players }),
    events: [{ type: 'PIECE_MOVED', pieceId: piece.id, from: piece.progress, path: pathForMove(piece.progress, choice.to) }],
  };
}
