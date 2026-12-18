import { BOT_DECISION_MS } from '../app/match-timing';
import { chooseBotAction } from '../core/bots';
import { currentPlayer } from '../core/movement';
import { applyAction } from '../core/rules';
import { asCoreAction, type Member, type Room } from './protocol';
import type { RoomService } from './room-service';

export function automaticAt(room: Room): number {
  if (room.status !== 'active' || !room.snapshot || !room.deadline_at) return Infinity;
  return currentPlayer(room.snapshot).kind === 'bot'
    ? Date.parse(room.updated_at) + BOT_DECISION_MS
    : Date.parse(room.deadline_at);
}

export async function processHostRoom(
  service: RoomService, room: Room, members: readonly Member[], active: () => boolean, serverNow: number,
): Promise<boolean> {
  const state = room.snapshot;
  if (room.status !== 'active' || !state) return false;

  const pending = await service.pending(room);
  if (!active()) return false;
  if (pending) {
    const seat = members.find(({ uid }) => uid === pending.actor_uid)?.seat;
    const result = seat === undefined ? undefined : applyAction(state, asCoreAction(pending.payload, seat));
    await service.resolve(room, pending.action_id, result?.ok ? result.state : null, result?.ok ? result.events : []);
    return true;
  }
  if (serverNow < automaticAt(room)) return false;
  const action = currentPlayer(state).kind === 'bot'
    ? chooseBotAction(state) : { type: 'TIMEOUT' as const, actor: state.currentSeat };
  if (!action) return false;
  const result = applyAction(state, action);
  if (!result.ok) throw new Error('El motor rechazó la acción automática.');
  await service.resolve(room, null, result.state, result.events);
  return true;
}
