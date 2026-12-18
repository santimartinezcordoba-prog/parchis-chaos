import { createGame } from '../core/rules';
import type { Action, DomainEvent, GameState } from '../core/types';

export type SeatCapacity = 2 | 3 | 4;
type TurnAction = Exclude<Action, { type: 'TIMEOUT' }>;
type WithoutActor<T> = T extends TurnAction ? Omit<T, 'actor'> : never;
export type RoomIntent = WithoutActor<TurnAction>;
export type RankingRow = { alias: string; games: number; wins: number; finished: number; mine: boolean };

export type Room = Readonly<{
  id: string;
  code: string;
  capacity: SeatCapacity;
  status: 'waiting' | 'active' | 'suspended' | 'finished';
  bot_count: number;
  last_roll: Extract<DomainEvent, { type: 'DICE_ROLLED' }> | null;
  started_at: string | null;
  deadline_at: string | null;
  updated_at: string;
  host_uid: string;
  epoch: number;
  revision: number;
  snapshot: GameState | null;
  events: readonly DomainEvent[];
  ack_action_id: string | null;
}>;

export type Member = Readonly<{ uid: string; seat: number; ready: boolean; connected: boolean }>;

export type PendingAction = Readonly<{
  action_id: string;
  actor_uid: string;
  epoch: number;
  base_revision: number;
  payload: RoomIntent;
}>;

export type ActionStatus = 'pending' | 'accepted' | 'rejected';

export function intentFor(action: Action): RoomIntent | undefined {
  if (action.type === 'TIMEOUT') return undefined;
  if (action.type === 'ROLL') return { type: 'ROLL' };
  if (action.type === 'MOVE') return { type: 'MOVE', pieceId: action.pieceId };
  return action.item === 'SHIELD'
    ? { type: action.type, item: action.item, pieceId: action.pieceId }
    : { type: action.type, item: action.item, tileIndex: action.tileIndex };
}

export function asCoreAction(intent: RoomIntent, actor: number): TurnAction {
  return { ...intent, actor };
}

/** A waiting lobby can start with two or more players, without filling all advertised slots. */
export function lobbyPlayerCount(members: readonly Member[], bots = 0): SeatCapacity | undefined {
  const size = members.length + bots;
  if (!members.length || !members.every(({ ready, connected }) => ready && connected)) return undefined;
  return size === 2 || size === 3 || size === 4 ? size : undefined;
}

export function createRoomGame(seed: number, seats: SeatCapacity, bots: number): GameState {
  const state = createGame(seed, 'humans', seats);
  return {
    ...state,
    players: state.players.map((player) => player.seat < seats - bots ? player : { ...player, kind: 'bot' }),
  };
}
