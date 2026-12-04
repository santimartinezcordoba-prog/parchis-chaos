import { applyAction, createGame } from '../core/rules';
import { asCoreAction, type Member, type Room } from './protocol';
import type { RoomService } from './room-service';

export async function processHostRoom(
  service: RoomService, room: Room, members: readonly Member[], seed: () => number, active: () => boolean,
): Promise<boolean> {
  if (room.status === 'waiting' && members.length === room.capacity) {
    await service.activate(room.id, createGame(seed(), 'humans', room.capacity));
    return true;
  }
  if (room.status !== 'active' || !room.snapshot) return false;

  const pending = await service.pending(room);
  if (!pending || !active()) return false;
  const seat = members.find(({ uid }) => uid === pending.actor_uid)?.seat;
  const result = seat === undefined ? undefined : applyAction(room.snapshot, asCoreAction(pending.payload, seat));
  await service.resolve(room, pending.action_id, result?.ok ? result.state : null, result?.ok ? result.events : []);
  return true;
}
