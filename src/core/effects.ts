import { COMMON_LENGTH, COMMON_TILES, FINISH_PROGRESS, portalDelta, positionForProgress } from './board';
import {
  canLand, changePiece, changePlayer, currentPlayer, land, occupantAt, openDestination, swapPieces, unprotected,
} from './movement';
import { drawUniform } from './rng';
import { standings } from './standings';
import {
  BOX_ITEMS, GLOBAL_EVENTS, type DomainEvent, type GameState, type Item, type MoveChoice, type Piece, type TileEffect,
} from './types';

const CATCH_UP_ITEMS = ['SHIELD', 'DOUBLE_TURN', 'PORTAL', 'TRICK_DIE'] as const satisfies readonly Item[];

function bombRain(state: GameState): GameState {
  const mines = state.mines.filter(({ owner }) => owner !== null);
  const open = COMMON_TILES.filter((tile) => tile.kind !== 'safe' && !occupantAt(state, tile)
    && !mines.some(({ tileIndex }) => tileIndex === tile.index));
  let rngState = state.rngState;
  for (let count = 0; count < 3 && open.length; count++) {
    const draw = drawUniform(rngState, open.length);
    rngState = draw.state;
    const tile = open.splice(draw.value, 1)[0]!;
    mines.push({ owner: null, tileIndex: tile.index });
  }
  return { ...state, mines, rngState };
}

export function globalEvent(state: GameState, source: 'round' | 'tile', events: DomainEvent[]): GameState {
  const draw = drawUniform(state.rngState, GLOBAL_EVENTS.length);
  const event = GLOBAL_EVENTS[draw.value]!;
  const counts = state.stats.events;
  let next: GameState = {
    ...state, rngState: draw.state,
    stats: { ...state.stats, events: { ...counts, [event]: counts[event] + 1 } },
  };
  let targetSeat: number | null = null;
  if (event === 'STEAL_TURN') {
    const { leader, tie } = standings(state);
    if (!tie) targetSeat = leader.seat;
  }
  events.push({ type: 'GLOBAL_EVENT', event, source, targetSeat });
  switch (event) {
    case 'BOMB_RAIN': return bombRain(next);
    case 'REVERSE_PORTALS': return { ...next, portalDirection: state.portalDirection === 1 ? -1 : 1 };
    case 'STEAL_TURN': return targetSeat === null ? next
      : changePlayer(next, { ...state.players[targetSeat]!, skipNext: true });
    case 'GLOBAL_MOVE':
      // Read occupancy after every move, in seat and piece order, even for trapped pieces.
      for (const { pieces } of state.players) {
        for (const piece of pieces) {
          if (typeof piece.progress !== 'number' || piece.progress + 2 >= COMMON_LENGTH) continue;
          if (openDestination(next, piece, piece.progress + 2)) {
            next = land(next, piece, piece.progress + 2, 'global', events);
          }
        }
      }
      return next;
  }
}

function collectItem(state: GameState, effect: 'box' | 'steal'): GameState {
  const owner = currentPlayer(state);
  if (owner.inventory !== null) return state;
  let next: GameState;
  let item: Item;
  if (effect === 'steal') {
    const rivals = state.players.filter((player) => player.seat !== owner.seat && player.inventory !== null);
    if (!rivals.length) return state;
    const draw = drawUniform(state.rngState, rivals.length);
    const rival = rivals[draw.value]!;
    item = rival.inventory!;
    next = changePlayer({ ...state, rngState: draw.state }, { ...rival, inventory: null });
  } else {
    const { last, gap } = standings(state);
    const pool = last.seat === owner.seat && gap >= 20 ? CATCH_UP_ITEMS : BOX_ITEMS;
    const draw = drawUniform(state.rngState, pool.length);
    item = pool[draw.value]!;
    next = { ...state, rngState: draw.state };
  }
  return changePlayer(next, { ...owner, inventory: item });
}

function applyEffect(
  state: GameState, piece: Piece, progress: number, effect: TileEffect, delta: number, events: DomainEvent[],
): GameState {
  const next: GameState = {
    ...state,
    stats: { ...state.stats, effects: { ...state.stats.effects, [effect]: state.stats.effects[effect] + 1 } },
  };
  const notice = { type: 'TILE_EFFECT', effect, pieceId: piece.id } as const;
  if (effect === 'box' || effect === 'steal') {
    const result = collectItem(next, effect);
    if (result === next) events.push({ ...notice, blocked: 'unavailable' });
    else {
      events.push(notice, { type: 'ITEM_FOUND', seat: next.currentSeat, item: currentPlayer(result).inventory! });
    }
    return result;
  }
  if (effect === 'chaos') {
    events.push(notice);
    return globalEvent(next, 'tile', events);
  }
  if (effect === 'shield') {
    events.push(notice);
    return changePiece(next, { ...piece, shieldExpiry: next.turnCounters[next.currentSeat]! + 1 });
  }
  if (effect === 'swap') {
    const rivals = state.players.flatMap((player) => player.color === piece.owner ? [] : player.pieces.filter(unprotected));
    if (!unprotected(piece) || !rivals.length) {
      events.push({ ...notice, blocked: 'unavailable' });
      return next;
    }
    const draw = drawUniform(next.rngState, rivals.length);
    events.push(notice);
    return swapPieces({ ...next, rngState: draw.state }, piece, rivals[draw.value]!, events);
  }
  if (effect !== 'portal' && piece.shieldExpiry !== null) {
    events.push({ ...notice, blocked: 'shield' });
    return changePiece(next, { ...piece, shieldExpiry: null });
  }
  if (effect === 'trap') {
    events.push(notice);
    return changePiece(next, { ...piece, trapExpiry: next.turnCounters[next.currentSeat]! + 1 });
  }
  const target = Math.min(COMMON_LENGTH - 1, Math.max(0, progress + (effect === 'portal' ? delta : -6)));
  if (!canLand(next, piece, target)) {
    events.push({ ...notice, blocked: 'destination' });
    return next;
  }
  events.push(notice);
  return target === progress ? next : land(next, piece, target, effect, events);
}

export function resolveMove(state: GameState, choice: MoveChoice, events: DomainEvent[]): GameState {
  const piece = currentPlayer(state).pieces.find(({ id }) => id === choice.pieceId)!;
  const progress = choice.to === 'FINISH' ? FINISH_PROGRESS : choice.to;
  let next = land(state, piece, progress, 'dice', events);
  const point = positionForProgress(piece.owner, progress);
  if (point.zone !== 'common' || point.kind === 'safe') return next;
  const moved = { ...piece, progress };
  const mine = next.mines.find(({ tileIndex }) => tileIndex === point.index);
  if (mine && mine.owner !== piece.owner) {
    next = { ...next, mines: next.mines.filter((entry) => entry !== mine) };
    return applyEffect(next, moved, progress, 'mine', 0, events);
  }
  if (point.kind === 'normal') return next;
  return applyEffect(next, moved, progress, point.kind, portalDelta(point.sector, state.portalDirection), events);
}
