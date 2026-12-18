import { BOARD_COLORS, FINISH_PROGRESS } from './board';
import { globalEvent, resolveMove } from './effects';
import { itemActions, useItem } from './items';
import { canLand, changePlayer, currentPlayer, isTrapped } from './movement';
import { rollDie } from './rng';
import { PIECE_SLOTS, type Action, type ActionResult, type DomainEvent, type GameState, type MoveChoice } from './types';

export function createGame(seed: number, mode: 'local' | 'bots' | 'humans' = 'local', seats: 2 | 3 | 4 = 4): GameState {
  const initialSeed = seed >>> 0;
  const colors = seats === 2 ? ['red', 'green'] as const : BOARD_COLORS.slice(0, seats);
  return {
    version: 1,
    seed: initialSeed,
    rngState: initialSeed,
    revision: 0,
    phase: 'PRE_ROLL',
    round: 1,
    currentSeat: 0,
    turnCounters: colors.map((_, seat) => Number(seat === 0)),
    turnMoved: false,
    extraUsed: false,
    extraPending: false,
    portalDirection: 1,
    dieOptions: null,
    itemUsed: false,
    dice: null,
    legalChoices: [],
    mines: [],
    winner: null,
    stats: {
      turns: 0, turnsWithoutMove: 0, rolls: 0, extraRolls: 0, captures: 0, itemsUsed: 0,
      skippedTurns: 0,
      effects: { bomb: 0, portal: 0, box: 0, trap: 0, mine: 0, swap: 0, steal: 0, chaos: 0, shield: 0 },
      events: { BOMB_RAIN: 0, REVERSE_PORTALS: 0, STEAL_TURN: 0, GLOBAL_MOVE: 0 },
    },
    players: colors.map((color, seat) => ({
      color, seat, skipNext: false, kind: mode === 'humans' || (seat === 0 && mode === 'local') ? 'human' : 'bot', inventory: null,
      pieces: PIECE_SLOTS.map((slot) => ({
        id: `${color}:${slot}`, owner: color, slot, progress: 'HOME', shieldExpiry: null, trapExpiry: null,
      })),
    })),
  };
}

export function choicesForRoll(state: GameState, roll: number): MoveChoice[] {
  const choices: MoveChoice[] = [];
  for (const piece of currentPlayer(state).pieces) {
    if (piece.progress === 'FINISH' || isTrapped(piece, state.turnCounters[state.currentSeat]!)) continue;
    if (piece.progress === 'HOME' && roll !== 5) continue;
    const target = piece.progress === 'HOME' ? 0 : piece.progress + roll;
    if (target <= FINISH_PROGRESS && canLand(state, piece, target)) {
      choices.push({ pieceId: piece.id, to: target === FINISH_PROGRESS ? 'FINISH' : target });
    }
  }
  return choices;
}

export function legalActions(state: GameState): readonly Action[] {
  const actor = state.currentSeat;
  if (state.phase === 'FINISHED') return [];
  if (state.phase === 'PRE_ROLL') return [{ type: 'ROLL', actor }, ...itemActions(state)];
  if (state.phase === 'ROLL_CHOICE') return [{ type: 'CHOOSE_DIE', actor, index: 0 }, { type: 'CHOOSE_DIE', actor, index: 1 }];
  return state.legalChoices.map(({ pieceId }) => ({ type: 'MOVE', actor, pieceId }));
}

function countTurn(state: GameState) {
  return {
    ...state.stats,
    turns: state.stats.turns + 1,
    turnsWithoutMove: state.stats.turnsWithoutMove + (state.turnMoved ? 0 : 1),
  };
}

function advanceSeat(state: GameState, events: DomainEvent[]): GameState {
  const player = currentPlayer(state);
  const turn = state.turnCounters[player.seat]!;
  const currentSeat = (state.currentSeat + 1) % state.players.length;
  let cleaned = changePlayer(state, {
    ...player,
    pieces: player.pieces.map((piece) => ({
      ...piece,
      shieldExpiry: piece.shieldExpiry !== null && piece.shieldExpiry <= turn ? null : piece.shieldExpiry,
      trapExpiry: piece.trapExpiry !== null && piece.trapExpiry <= turn ? null : piece.trapExpiry,
    })),
  });
  if (currentSeat === 0 && state.round % 5 === 0) cleaned = globalEvent(cleaned, 'round', events);
  return {
    ...cleaned,
    currentSeat,
    turnCounters: state.turnCounters.map((value, seat) => value + (seat === currentSeat ? 1 : 0)),
    round: state.round + (currentSeat === 0 ? 1 : 0),
    phase: 'PRE_ROLL', dice: null, legalChoices: [], turnMoved: false, extraUsed: false, extraPending: false, itemUsed: false,
    stats: countTurn(cleaned),
  };
}

function endRoll(state: GameState, events: DomainEvent[]): GameState {
  const player = currentPlayer(state);
  if (player.pieces.every(({ progress }) => progress === 'FINISH')) {
    events.push({ type: 'GAME_WON', color: player.color });
    return { ...state, phase: 'FINISHED', dice: null, legalChoices: [], winner: player.color, stats: countTurn(state) };
  }
  if ((state.dice === 6 || state.extraPending) && !state.extraUsed) {
    events.push({ type: 'EXTRA_ROLL', seat: state.currentSeat });
    return { ...state, phase: 'PRE_ROLL', dice: null, legalChoices: [], extraUsed: true, extraPending: false };
  }
  let next = advanceSeat(state, events);
  while (currentPlayer(next).skipNext) {
    events.push({ type: 'TURN_SKIPPED', seat: next.currentSeat });
    next = changePlayer(next, { ...currentPlayer(next), skipNext: false });
    next = advanceSeat({ ...next, stats: { ...next.stats, skippedTurns: next.stats.skippedTurns + 1 } }, events);
  }
  return next;
}

export function applyAction(state: GameState, request: Action): ActionResult {
  if (request.actor !== state.currentSeat) return { ok: false, reason: 'wrong-actor' };
  if (state.phase === 'FINISHED') return { ok: false, reason: 'wrong-phase' };

  const action = request.type === 'TIMEOUT' ? legalActions(state)[0]! : request;
  const revision = state.revision + 1;
  const events: DomainEvent[] = [];

  if (action.type === 'ROLL' || action.type === 'CHOOSE_DIE') {
    if (action.type === 'ROLL' ? state.phase !== 'PRE_ROLL' : state.phase !== 'ROLL_CHOICE') {
      return { ok: false, reason: 'wrong-phase' };
    }
    if (action.type === 'CHOOSE_DIE' && action.index !== 0 && action.index !== 1) {
      return { ok: false, reason: 'illegal-move' };
    }
    const draw = action.type === 'ROLL' ? rollDie(state.rngState)
      : { value: state.dieOptions![action.index], state: state.rngState };
    const legalChoices = choicesForRoll(state, draw.value);
    const rolled: GameState = {
      ...state, revision, rngState: draw.state, dice: draw.value, dieOptions: null,
      stats: { ...state.stats, rolls: state.stats.rolls + 1, extraRolls: state.stats.extraRolls + (state.extraUsed ? 1 : 0) },
    };
    events.push({ type: 'DICE_ROLLED', seat: action.actor, value: draw.value });
    return {
      ok: true,
      state: legalChoices.length ? { ...rolled, phase: 'SELECT_MOVE', legalChoices } : endRoll(rolled, events),
      events,
    };
  }

  if (action.type === 'USE_ITEM') {
    if (state.phase !== 'PRE_ROLL') return { ok: false, reason: 'wrong-phase' };
    const used = useItem(state, action, events);
    if (!used) return { ok: false, reason: 'illegal-item' };
    return { ok: true, state: { ...used, revision }, events };
  }

  if (state.phase !== 'SELECT_MOVE' || action.type !== 'MOVE') return { ok: false, reason: 'wrong-phase' };
  const choice = state.legalChoices.find(({ pieceId }) => pieceId === action.pieceId);
  if (!choice) return { ok: false, reason: 'illegal-move' };
  const moved = resolveMove({ ...state, turnMoved: true, revision }, choice, events);
  return { ok: true, state: endRoll(moved, events), events };
}
