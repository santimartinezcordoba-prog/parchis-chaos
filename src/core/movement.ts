import { COMMON_LENGTH, FINISH_PROGRESS, positionForProgress, type BoardPosition } from './board';
import type { DomainEvent, GameState, MoveChoice, Piece, PieceMoved, Player, Progress, TileEffect } from './types';
import { drawUniform } from './rng';

export function pointOf(piece: Piece): BoardPosition | undefined {
  return typeof piece.progress === 'number' ? positionForProgress(piece.owner, piece.progress) : undefined;
}

export function occupantAt(state: GameState, point: BoardPosition): Piece | undefined {
  for (const { pieces } of state.players) {
    for (const piece of pieces) {
      if (pointOf(piece) === point) return piece;
    }
  }
  return undefined;
}

export function currentPlayer(state: GameState): Player {
  return state.players[state.currentSeat]!;
}

export function changePlayer(state: GameState, player: Player): GameState {
  return { ...state, players: state.players.map((entry) => entry.seat === player.seat ? player : entry) };
}

function changePiece(state: GameState, piece: Piece): GameState {
  const player = state.players.find(({ color }) => color === piece.owner)!;
  return changePlayer(state, { ...player, pieces: player.pieces.map((entry) => entry.id === piece.id ? piece : entry) });
}

export function canLand(state: GameState, piece: Piece, progress: number): boolean {
  const point = positionForProgress(piece.owner, progress);
  if (point.zone === 'finish' || (point.zone === 'common' && point.kind === 'safe')) return true;
  const occupant = occupantAt(state, point);
  return !occupant || occupant.id === piece.id || (
    point.zone === 'common' && occupant.owner !== piece.owner && occupant.shieldExpiry === null
  );
}

export function isTrapped(piece: Piece, turn: number): boolean {
  return piece.trapExpiry === turn;
}

function pathForMove(from: Progress, progress: number): readonly Progress[] {
  const start = typeof from === 'number' ? from : -1;
  const step = Math.sign(progress - start);
  return Array.from({ length: Math.abs(progress - start) }, (_, index) => {
    const node = start + step * (index + 1);
    return node === FINISH_PROGRESS ? 'FINISH' : node;
  });
}

function land(
  state: GameState, piece: Piece, progress: number, cause: PieceMoved['cause'], events: DomainEvent[],
): GameState {
  const point = positionForProgress(piece.owner, progress);
  const rival = point.zone === 'common' && point.kind !== 'safe' ? occupantAt(state, point) : undefined;
  const placed = { ...piece, progress: progress === FINISH_PROGRESS ? 'FINISH' as const : progress };
  let next = changePiece(state, placed);
  events.push({ type: 'PIECE_MOVED', pieceId: piece.id, from: piece.progress, path: pathForMove(piece.progress, progress), cause });

  if (rival && rival.owner !== piece.owner) {
    next = changePiece(next, { ...rival, progress: 'HOME', shieldExpiry: null, trapExpiry: null });
    next = { ...next, stats: { ...next.stats, captures: next.stats.captures + 1 } };
    events.push({ type: 'PIECE_CAPTURED', pieceId: rival.id, by: piece.id });
  }
  return next;
}

function applyEffect(
  state: GameState, piece: Piece, progress: number, effect: TileEffect, portalDelta: number, events: DomainEvent[],
): GameState {
  let next = {
    ...state,
    stats: { ...state.stats, effects: { ...state.stats.effects, [effect]: state.stats.effects[effect] + 1 } },
  };

  if (effect === 'box') {
    events.push({ type: 'TILE_EFFECT', effect, pieceId: piece.id });
    const owner = currentPlayer(next);
    if (owner.inventory !== null) return next;
    const draw = drawUniform(next.rngState, 2);
    const item = draw.value === 0 ? 'SHIELD' : 'MINE';
    events.push({ type: 'ITEM_FOUND', seat: owner.seat, item });
    return changePlayer({ ...next, rngState: draw.state }, { ...owner, inventory: item });
  }

  if (effect !== 'portal' && piece.shieldExpiry !== null) {
    events.push({ type: 'TILE_EFFECT', effect, pieceId: piece.id, blocked: 'shield' });
    return changePiece(next, { ...piece, shieldExpiry: null });
  }

  if (effect === 'trap') {
    events.push({ type: 'TILE_EFFECT', effect, pieceId: piece.id });
    return changePiece(next, { ...piece, trapExpiry: next.turnCounters[next.currentSeat]! + 1 });
  }

  const target = Math.min(COMMON_LENGTH - 1, Math.max(0, progress + (effect === 'portal' ? portalDelta : -6)));
  if (!canLand(next, piece, target)) {
    events.push({ type: 'TILE_EFFECT', effect, pieceId: piece.id, blocked: 'destination' });
    return next;
  }

  events.push({ type: 'TILE_EFFECT', effect, pieceId: piece.id });
  if (target !== progress) next = land(next, piece, target, effect, events);
  return next;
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
  const portalDelta = point.sector === 'red' || point.sector === 'green' ? 4 : -4;
  return applyEffect(next, moved, progress, point.kind, portalDelta, events);
}
