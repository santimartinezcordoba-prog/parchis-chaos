import type { BoardColor, TileKind } from './board';

export const PIECE_SLOTS = [0, 1, 2, 3] as const;
export type PieceSlot = (typeof PIECE_SLOTS)[number];
export type PieceId = `${BoardColor}:${PieceSlot}`;
export type Progress = number | 'HOME' | 'FINISH';
export const BOX_ITEMS = ['SHIELD', 'MINE', 'DOUBLE_TURN', 'SWAP', 'PORTAL', 'TRICK_DIE', 'MAGNET', 'SABOTAGE'] as const;
export type Item = (typeof BOX_ITEMS)[number];
export const GLOBAL_EVENTS = ['BOMB_RAIN', 'REVERSE_PORTALS', 'STEAL_TURN', 'GLOBAL_MOVE'] as const;
export type GlobalEvent = (typeof GLOBAL_EVENTS)[number];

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
  skipNext: boolean;
  inventory: Item | null;
  pieces: readonly Piece[];
}>;

export type Mine = Readonly<{ owner: BoardColor | null; tileIndex: number }>;
export type MoveChoice = Readonly<{ pieceId: PieceId; to: Exclude<Progress, 'HOME'> }>;
export type TileEffect = Exclude<TileKind, 'normal' | 'safe'> | 'mine';

export type MatchStats = Readonly<{
  turns: number;
  turnsWithoutMove: number;
  rolls: number;
  extraRolls: number;
  captures: number;
  itemsUsed: number;
  skippedTurns: number;
  events: Readonly<Record<GlobalEvent, number>>;
  effects: Readonly<Record<TileEffect, number>>;
}>;

export type GameState = Readonly<{
  version: 1;
  seed: number;
  rngState: number;
  revision: number;
  phase: 'PRE_ROLL' | 'ROLL_CHOICE' | 'SELECT_MOVE' | 'FINISHED';
  round: number;
  currentSeat: number;
  turnCounters: readonly number[];
  turnMoved: boolean;
  extraUsed: boolean;
  extraPending: boolean;
  portalDirection: 1 | -1;
  dieOptions: readonly [number, number] | null;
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
  | { type: 'USE_ITEM'; actor: number; item: 'MINE'; tileIndex: number }
  | { type: 'USE_ITEM'; actor: number; item: 'DOUBLE_TURN' | 'TRICK_DIE' }
  | { type: 'USE_ITEM'; actor: number; item: 'SWAP'; pieceId: PieceId; targetId: PieceId }
  | { type: 'USE_ITEM'; actor: number; item: 'PORTAL'; pieceId: PieceId; delta: 4 | -4 }
  | { type: 'USE_ITEM'; actor: number; item: 'MAGNET'; targetId: PieceId }
  | { type: 'USE_ITEM'; actor: number; item: 'SABOTAGE'; targetSeat: number };

export type Action =
  | { type: 'ROLL'; actor: number }
  | { type: 'CHOOSE_DIE'; actor: number; index: 0 | 1 }
  | { type: 'MOVE'; actor: number; pieceId: PieceId }
  | { type: 'TIMEOUT'; actor: number }
  | ItemAction;

export type PieceMoved = Readonly<{
  type: 'PIECE_MOVED';
  pieceId: PieceId;
  from: Progress;
  path: readonly Progress[];
  cause: 'dice' | 'bomb' | 'portal' | 'mine' | 'swap' | 'magnet' | 'global';
}>;

export type PieceCaptured = Readonly<{ type: 'PIECE_CAPTURED'; pieceId: PieceId; by: PieceId }>;

export type DomainEvent =
  | { type: 'DICE_ROLLED'; seat: number; value: number }
  | { type: 'EXTRA_ROLL'; seat: number }
  | { type: 'ITEM_USED'; action: ItemAction }
  | { type: 'ITEM_FOUND'; seat: number; item: Item }
  | { type: 'TILE_EFFECT'; effect: TileEffect; pieceId: PieceId; blocked?: 'shield' | 'destination' | 'unavailable' }
  | { type: 'GLOBAL_EVENT'; event: GlobalEvent; source: 'round' | 'tile'; targetSeat: number | null }
  | { type: 'TURN_SKIPPED'; seat: number }
  | { type: 'GAME_WON'; color: BoardColor }
  | PieceMoved
  | PieceCaptured;

export type ActionResult =
  | { ok: true; state: GameState; events: readonly DomainEvent[] }
  | { ok: false; reason: 'wrong-actor' | 'wrong-phase' | 'illegal-move' | 'illegal-item' };
