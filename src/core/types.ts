import type { BoardColor } from './board';

export const PIECE_SLOTS = [0, 1, 2, 3] as const;
export type PieceSlot = (typeof PIECE_SLOTS)[number];
export type PieceId = `${BoardColor}:${PieceSlot}`;
export type Progress = number | 'HOME' | 'FINISH';
export type Item = 'SHIELD' | 'MINE';

export type Piece = Readonly<{
  id: PieceId;
  owner: BoardColor;
  slot: PieceSlot;
  progress: Progress;
  shieldExpiry: number | null;
  trapExpiry: number | null;
}>;

export type Player = Readonly<{
  seat: number;
  color: BoardColor;
  kind: 'human' | 'bot';
  inventory: Item | null;
  pieces: readonly Piece[];
}>;

export type Mine = Readonly<{ owner: BoardColor; tileIndex: number }>;
export type MoveChoice = Readonly<{ pieceId: PieceId; to: Exclude<Progress, 'HOME'> }>;
export type TileEffect = 'bomb' | 'portal' | 'box' | 'trap' | 'mine';

export type MatchStats = Readonly<{
  turns: number;
  turnsWithoutMove: number;
  rolls: number;
  extraRolls: number;
  captures: number;
  itemsUsed: number;
  effects: Readonly<Record<TileEffect, number>>;
}>;

export type GameState = Readonly<{
  version: 1;
  seed: number;
  rngState: number;
  revision: number;
  phase: 'PRE_ROLL' | 'SELECT_MOVE' | 'FINISHED';
  round: number;
  currentSeat: number;
  turnCounters: readonly number[];
  turnMoved: boolean;
  extraUsed: boolean;
  itemUsed: boolean;
  players: readonly Player[];
  dice: number | null;
  legalChoices: readonly MoveChoice[];
  mines: readonly Mine[];
  winner: BoardColor | null;
  stats: MatchStats;
}>;

export type ItemAction =
  | { type: 'USE_ITEM'; actor: number; item: 'SHIELD'; pieceId: PieceId }
  | { type: 'USE_ITEM'; actor: number; item: 'MINE'; tileIndex: number };

export type Action =
  | { type: 'ROLL'; actor: number }
  | { type: 'MOVE'; actor: number; pieceId: PieceId }
  | { type: 'TIMEOUT'; actor: number }
  | ItemAction;

export type PieceMoved = Readonly<{
  type: 'PIECE_MOVED';
  pieceId: PieceId;
  from: Progress;
  path: readonly Progress[];
  cause: 'dice' | 'bomb' | 'portal' | 'mine';
}>;

export type PieceCaptured = Readonly<{ type: 'PIECE_CAPTURED'; pieceId: PieceId; by: PieceId }>;

export type DomainEvent =
  | { type: 'DICE_ROLLED'; seat: number; value: number }
  | { type: 'EXTRA_ROLL'; seat: number }
  | { type: 'ITEM_USED'; action: ItemAction }
  | { type: 'ITEM_FOUND'; seat: number; item: Item }
  | { type: 'TILE_EFFECT'; effect: TileEffect; pieceId: PieceId; blocked?: 'shield' | 'destination' }
  | { type: 'GAME_WON'; color: BoardColor }
  | PieceMoved
  | PieceCaptured;

export type ActionResult =
  | { ok: true; state: GameState; events: readonly DomainEvent[] }
  | { ok: false; reason: 'wrong-actor' | 'wrong-phase' | 'illegal-move' | 'illegal-item' };
