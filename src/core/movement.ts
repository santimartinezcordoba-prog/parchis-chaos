import { commonProgress, FINISH_PROGRESS, positionForProgress, type BoardPosition } from './board';
import type { DomainEvent, GameState, Piece, PieceId, PieceMoved, Player, Progress } from './types';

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

export function changePiece(state: GameState, piece: Piece): GameState {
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

export function land(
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

export function pieceById(state: GameState, id: PieceId): Piece {
  for (const player of state.players) {
    const piece = player.pieces.find((candidate) => candidate.id === id);
    if (piece) return piece;
  }
  throw new Error('Ficha inexistente.');
}

export function unprotected(piece: Piece): boolean {
  const point = pointOf(piece);
  return point?.zone === 'common' && point.kind !== 'safe' && piece.shieldExpiry === null;
}

export function openDestination(state: GameState, piece: Piece, progress: number): boolean {
  if (progress < 0) return false;
  const point = positionForProgress(piece.owner, progress);
  return point.zone === 'common' && (point.kind === 'safe' || !occupantAt(state, point));
}

export function swapPieces(state: GameState, own: Piece, rival: Piece, events: DomainEvent[]): GameState {
  // Resolve both destinations against the original board, without capture or secondary effects.
  function relocate(piece: Piece, other: Piece) {
    const target = pointOf(other);
    if (target?.zone !== 'common') throw new Error('Intercambio fuera del anillo.');
    const progress = commonProgress(piece.owner, target.index);
    events.push({ type: 'PIECE_MOVED', pieceId: piece.id, from: piece.progress, path: [progress], cause: 'swap' });
    return { ...piece, progress };
  }
  return changePiece(changePiece(state, relocate(own, rival)), relocate(rival, own));
}
