import { BOARD_COLORS, COMMON_LENGTH, FINISH_PROGRESS, positionForProgress } from './board';
import { canLand, changePlayer, currentPlayer, isTrapped, occupantAt, pointOf, resolveMove } from './movement';
import { rollDie } from './rng';
import { PIECE_SLOTS, type Action, type ActionResult, type DomainEvent, type GameState, type ItemAction, type MoveChoice } from './types';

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
    itemUsed: false,
    dice: null,
    legalChoices: [],
    mines: [],
    winner: null,
    stats: {
      turns: 0, turnsWithoutMove: 0, rolls: 0, extraRolls: 0, captures: 0, itemsUsed: 0,
      effects: { bomb: 0, portal: 0, box: 0, trap: 0, mine: 0 },
    },
    players: colors.map((color, seat) => ({
      color, seat, kind: mode === 'humans' || (seat === 0 && mode === 'local') ? 'human' : 'bot', inventory: null,
      pieces: PIECE_SLOTS.map((slot) => ({
        id: `${color}:${slot}`, owner: color, slot, progress: 'HOME', shieldExpiry: null, trapExpiry: null,
      })),
    })),
  };
}

function choicesForRoll(state: GameState, roll: number): MoveChoice[] {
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

function itemActions(state: GameState): readonly ItemAction[] {
  const { seat: actor, inventory, pieces } = currentPlayer(state);
  if (state.extraUsed || state.itemUsed || inventory === null) return [];
  if (inventory === 'SHIELD') {
    return pieces.filter((piece) => pointOf(piece)?.zone === 'common' && piece.shieldExpiry === null)
      .map(({ id }) => ({ type: 'USE_ITEM', actor, item: 'SHIELD', pieceId: id }));
  }

  const cells = new Set<number>();
  for (const piece of pieces) {
    if (typeof piece.progress !== 'number' || piece.progress >= COMMON_LENGTH) continue;
    for (let distance = 1; distance <= 6 && piece.progress + distance < COMMON_LENGTH; distance += 1) {
      const point = positionForProgress(piece.owner, piece.progress + distance);
      if (point.zone === 'common' && point.kind !== 'safe' && !occupantAt(state, point)
        && !state.mines.some(({ tileIndex }) => tileIndex === point.index)) cells.add(point.index);
    }
  }
  return [...cells].sort((a, b) => a - b).map((tileIndex) => ({ type: 'USE_ITEM', actor, item: 'MINE', tileIndex }));
}

export function legalActions(state: GameState): readonly Action[] {
  const actor = state.currentSeat;
  if (state.phase === 'FINISHED') return [];
  if (state.phase === 'PRE_ROLL') return [{ type: 'ROLL', actor }, ...itemActions(state)];
  return state.legalChoices.map(({ pieceId }) => ({ type: 'MOVE', actor, pieceId }));
}

function countTurn(state: GameState) {
  return {
    ...state.stats,
    turns: state.stats.turns + 1,
    turnsWithoutMove: state.stats.turnsWithoutMove + (state.turnMoved ? 0 : 1),
  };
}

function endTurn(state: GameState): GameState {
  const player = currentPlayer(state);
  const turn = state.turnCounters[player.seat]!;
  const currentSeat = (state.currentSeat + 1) % state.players.length;
  const cleaned = changePlayer(state, {
    ...player,
    pieces: player.pieces.map((piece) => ({
      ...piece,
      shieldExpiry: piece.shieldExpiry !== null && piece.shieldExpiry <= turn ? null : piece.shieldExpiry,
      trapExpiry: piece.trapExpiry !== null && piece.trapExpiry <= turn ? null : piece.trapExpiry,
    })),
  });
  return {
    ...cleaned,
    currentSeat,
    turnCounters: state.turnCounters.map((value, seat) => value + (seat === currentSeat ? 1 : 0)),
    round: state.round + (currentSeat === 0 ? 1 : 0),
    phase: 'PRE_ROLL', dice: null, legalChoices: [], turnMoved: false, extraUsed: false, itemUsed: false,
    stats: countTurn(state),
  };
}

function endRoll(state: GameState, events: DomainEvent[]): GameState {
  const player = currentPlayer(state);
  if (player.pieces.every(({ progress }) => progress === 'FINISH')) {
    events.push({ type: 'GAME_WON', color: player.color });
    return { ...state, phase: 'FINISHED', dice: null, legalChoices: [], winner: player.color, stats: countTurn(state) };
  }
  if (state.dice === 6 && !state.extraUsed) {
    events.push({ type: 'EXTRA_ROLL', seat: state.currentSeat });
    return { ...state, phase: 'PRE_ROLL', dice: null, legalChoices: [], extraUsed: true };
  }
  return endTurn(state);
}

function useItem(state: GameState, action: ItemAction): GameState | undefined {
  const valid = itemActions(state).some((entry) => entry.item === 'SHIELD'
    ? action.item === 'SHIELD' && entry.pieceId === action.pieceId
    : action.item === 'MINE' && entry.tileIndex === action.tileIndex);
  if (!valid) return undefined;
  const player = currentPlayer(state);
  const next = {
    ...state, itemUsed: true, stats: { ...state.stats, itemsUsed: state.stats.itemsUsed + 1 },
  };
  if (action.item === 'SHIELD') {
    return changePlayer(next, {
      ...player, inventory: null,
      pieces: player.pieces.map((piece) => piece.id === action.pieceId
        ? { ...piece, shieldExpiry: state.turnCounters[player.seat]! + 1 } : piece),
    });
  }
  const mines = state.mines.filter(({ owner }) => owner !== player.color);
  mines.push({ owner: player.color, tileIndex: action.tileIndex });
  return changePlayer({ ...next, mines }, { ...player, inventory: null });
}

export function applyAction(state: GameState, request: Action): ActionResult {
  if (request.actor !== state.currentSeat) return { ok: false, reason: 'wrong-actor' };
  if (state.phase === 'FINISHED') return { ok: false, reason: 'wrong-phase' };

  const action = request.type === 'TIMEOUT' ? legalActions(state)[0]! : request;
  const revision = state.revision + 1;
  const events: DomainEvent[] = [];

  if (action.type === 'ROLL') {
    if (state.phase !== 'PRE_ROLL') return { ok: false, reason: 'wrong-phase' };
    const draw = rollDie(state.rngState);
    const legalChoices = choicesForRoll(state, draw.value);
    const rolled: GameState = {
      ...state, revision, rngState: draw.state, dice: draw.value,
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
    const used = useItem(state, action);
    if (!used) return { ok: false, reason: 'illegal-item' };
    return { ok: true, state: { ...used, revision }, events: [{ type: 'ITEM_USED', action }] };
  }

  if (state.phase !== 'SELECT_MOVE' || action.type !== 'MOVE') return { ok: false, reason: 'wrong-phase' };
  const choice = state.legalChoices.find(({ pieceId }) => pieceId === action.pieceId);
  if (!choice) return { ok: false, reason: 'illegal-move' };
  const moved = resolveMove({ ...state, turnMoved: true, revision }, choice, events);
  return { ok: true, state: endRoll(moved, events), events };
}
