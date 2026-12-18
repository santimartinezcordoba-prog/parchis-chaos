import { COMMON_LENGTH, positionForProgress } from './board';
import {
  canLand, changePiece, changePlayer, currentPlayer, isTrapped, land, occupantAt, openDestination, pieceById,
  pointOf, swapPieces, unprotected,
} from './movement';
import { rollDie } from './rng';
import type { DomainEvent, GameState, ItemAction, Piece } from './types';

function mineTargets(state: GameState, pieces: readonly Piece[]): number[] {
  const cells = new Set<number>();
  for (const piece of pieces) {
    if (typeof piece.progress !== 'number') continue;
    for (let distance = 1; distance <= 6 && piece.progress + distance < COMMON_LENGTH; distance++) {
      const point = positionForProgress(piece.owner, piece.progress + distance);
      if (point.zone === 'common' && point.kind !== 'safe' && !occupantAt(state, point)
        && !state.mines.some(({ tileIndex }) => tileIndex === point.index)) cells.add(point.index);
    }
  }
  return [...cells].sort((a, b) => a - b);
}

export function itemActions(state: GameState): readonly ItemAction[] {
  const { seat: actor, inventory, pieces } = currentPlayer(state);
  if (state.phase !== 'PRE_ROLL' || state.extraUsed || state.itemUsed || inventory === null) return [];
  const type = 'USE_ITEM';
  const actions: ItemAction[] = [];
  const turn = state.turnCounters[actor]!;
  switch (inventory) {
    case 'DOUBLE_TURN':
    case 'TRICK_DIE':
      return [{ type, actor, item: inventory }];
    case 'SHIELD':
      return pieces.filter((piece) => pointOf(piece)?.zone === 'common' && piece.shieldExpiry === null)
        .map(({ id }) => ({ type, actor, item: 'SHIELD', pieceId: id }));
    case 'MINE':
      return mineTargets(state, pieces).map((tileIndex) => ({ type, actor, item: 'MINE', tileIndex }));
    case 'SABOTAGE':
      return state.players.filter((other) => other.seat !== actor && other.inventory !== null)
        .map(({ seat }) => ({ type, actor, item: 'SABOTAGE', targetSeat: seat }));
    case 'PORTAL':
      for (const piece of pieces) {
        if (typeof piece.progress !== 'number' || piece.progress >= COMMON_LENGTH || isTrapped(piece, turn)) continue;
        for (const delta of [4, -4] as const) {
          const to = piece.progress + delta;
          if (to >= 0 && to < COMMON_LENGTH && canLand(state, piece, to)) {
            actions.push({ type, actor, item: 'PORTAL', pieceId: piece.id, delta });
          }
        }
      }
      break;
    case 'SWAP':
    case 'MAGNET':
      for (const other of state.players) {
        if (other.seat === actor) continue;
        for (const rival of other.pieces) {
          if (!unprotected(rival) || typeof rival.progress !== 'number') continue;
          if (inventory === 'SWAP') {
            for (const piece of pieces) {
              if (unprotected(piece) && !isTrapped(piece, turn)) {
                actions.push({ type, actor, item: 'SWAP', pieceId: piece.id, targetId: rival.id });
              }
            }
          } else if (openDestination(state, rival, rival.progress - 2)) {
            const target = pointOf(rival);
            if (target?.zone !== 'common') continue;
            const inRange = pieces.some((piece) => {
              const point = pointOf(piece);
              if (point?.zone !== 'common') return false;
              const distance = (target.index - point.index + COMMON_LENGTH) % COMMON_LENGTH;
              return distance >= 1 && distance <= 6;
            });
            if (inRange) actions.push({ type, actor, item: 'MAGNET', targetId: rival.id });
          }
        }
      }
  }
  return actions;
}

export function useItem(state: GameState, request: ItemAction, events: DomainEvent[]): GameState | undefined {
  // Match flat action fields independent of the key order returned by Postgres jsonb.
  const action = itemActions(state).find((candidate) =>
    Object.keys(candidate).length === Object.keys(request).length
    && Object.entries(candidate).every(([key, value]) => Reflect.get(request, key) === value));
  if (!action) return undefined;
  const player = currentPlayer(state);
  const next = changePlayer({
    ...state, itemUsed: true, stats: { ...state.stats, itemsUsed: state.stats.itemsUsed + 1 },
  }, { ...player, inventory: null });
  events.push({ type: 'ITEM_USED', action });
  switch (action.item) {
    case 'DOUBLE_TURN': return { ...next, extraPending: true };
    case 'TRICK_DIE': {
      const first = rollDie(next.rngState);
      const second = rollDie(first.state);
      return { ...next, phase: 'ROLL_CHOICE', dieOptions: [first.value, second.value], rngState: second.state };
    }
    case 'SHIELD': {
      const piece = pieceById(next, action.pieceId);
      return changePiece(next, { ...piece, shieldExpiry: state.turnCounters[player.seat]! + 1 });
    }
    case 'MINE': {
      const mines = state.mines.filter(({ owner }) => owner !== player.color);
      mines.push({ owner: player.color, tileIndex: action.tileIndex });
      return { ...next, mines };
    }
    case 'SABOTAGE':
      return changePlayer(next, { ...state.players[action.targetSeat]!, inventory: null });
    case 'SWAP':
      return swapPieces(next, pieceById(next, action.pieceId), pieceById(next, action.targetId), events);
    case 'PORTAL': {
      const piece = pieceById(next, action.pieceId);
      return land(next, piece, Number(piece.progress) + action.delta, 'portal', events);
    }
    case 'MAGNET': {
      const rival = pieceById(next, action.targetId);
      return land(next, rival, Number(rival.progress) - 2, 'magnet', events);
    }
  }
}
