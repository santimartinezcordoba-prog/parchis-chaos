import type { Action, DomainEvent, GameState } from '../core/types';

export type SeatCapacity = 2 | 3 | 4;
type TurnAction = Extract<Action, { type: 'ROLL' | 'MOVE' }>;
export type RoomIntent = Omit<Extract<TurnAction, { type: 'ROLL' }>, 'actor'>
  | Omit<Extract<TurnAction, { type: 'MOVE' }>, 'actor'>;

export type Room = Readonly<{
  id: string;
  code: string;
  capacity: SeatCapacity;
  status: 'waiting' | 'active' | 'finished';
  host_uid: string;
  epoch: number;
  revision: number;
  snapshot: GameState | null;
  events: readonly DomainEvent[];
  ack_action_id: string | null;
}>;

export type Member = Readonly<{ uid: string; seat: number; ready: boolean }>;

export type PendingAction = Readonly<{
  action_id: string;
  actor_uid: string;
  epoch: number;
  base_revision: number;
  payload: RoomIntent;
}>;

export type ActionStatus = 'pending' | 'accepted' | 'rejected';

export function intentFor(action: Action): RoomIntent | undefined {
  if (action.type === 'ROLL') return { type: 'ROLL' };
  if (action.type === 'MOVE') return { type: 'MOVE', pieceId: action.pieceId };
  return undefined;
}

export function asCoreAction(intent: RoomIntent, actor: number): TurnAction {
  return intent.type === 'ROLL' ? { type: 'ROLL', actor } : { type: 'MOVE', actor, pieceId: intent.pieceId };
}

/** A waiting lobby can start with two or more players, without filling all advertised slots. */
export function lobbyPlayerCount(members: readonly Member[]): SeatCapacity | undefined {
  const size = members.length;
  return (size === 2 || size === 3 || size === 4) && members.every(({ ready }) => ready) ? size : undefined;
}
