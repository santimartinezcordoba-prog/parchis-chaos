import type { BoardColor } from './board';

export const PIECE_SLOTS = [0, 1, 2, 3] as const;
export type PieceSlot = (typeof PIECE_SLOTS)[number];
export type PieceId = `${BoardColor}:${PieceSlot}`;
export type Progress = number | 'HOME' | 'FINISH';

export type Piece = Readonly<{
  id: PieceId;
  owner: BoardColor;
  slot: PieceSlot;
  progress: Progress;
}>;

export type Player = Readonly<{
  seat: number;
  color: BoardColor;
  kind: 'human';
  pieces: readonly Piece[];
}>;

export type MoveChoice = Readonly<{ pieceId: PieceId; to: Exclude<Progress, 'HOME'> }>;

export type GameState = Readonly<{
  version: 1;
  seed: number;
  rngState: number;
  revision: number;
  phase: 'PRE_ROLL' | 'SELECT_MOVE';
  round: number;
  currentSeat: number;
  players: readonly Player[];
  dice: number | null;
  legalChoices: readonly MoveChoice[];
}>;

export type Action =
  | { type: 'ROLL'; actor: number }
  | { type: 'MOVE'; actor: number; pieceId: PieceId };

export type PieceMoved = Readonly<{
  type: 'PIECE_MOVED';
  pieceId: PieceId;
  from: Progress;
  path: readonly Progress[];
}>;

export type DomainEvent =
  | { type: 'DICE_ROLLED'; seat: number; value: number }
  | PieceMoved;

export type ActionResult =
  | { ok: true; state: GameState; events: readonly DomainEvent[] }
  | { ok: false; reason: 'wrong-actor' | 'wrong-phase' | 'illegal-move' };
