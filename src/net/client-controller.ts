import { createGame } from '../core/rules';
import { processHostRoom } from './host-controller';
import { lobbyPlayerCount, type Member, type Room, type RoomIntent } from './protocol';
import { roomError, type RoomService } from './room-service';

export type RoomView = Readonly<{
  room: Room | null;
  members: readonly Member[];
  seat: number | null;
  host: boolean;
  connected: boolean;
  pending: boolean;
  lobbyBusy: boolean;
  error: string | null;
}>;

export function createClientController(
  service: RoomService, uid: string, roomId: string, seed: () => number, onView: (view: RoomView) => void,
) {
  let room: Room | null = null;
  let members: readonly Member[] = [];
  let connected = false;
  let error: string | null = null;
  let pending: { id: string; revision: number } | null = null;
  let lobbyBusy = false;
  let dirty = false;
  let working = false;
  let closed = false;

  function notify() {
    if (!closed) onView({
      room, members, connected, pending: pending !== null, lobbyBusy, error,
      seat: members.find((member) => member.uid === uid)?.seat ?? null,
      host: room?.host_uid === uid,
    });
  }

  async function refresh() {
    if (working || closed || !connected) return;
    working = true;
    try {
      while (dirty && !closed && connected) {
        dirty = false;
        const read = await service.read(roomId);
        if (closed) break;
        room = read.room;
        members = read.members;
        if (pending) {
          const sent = pending;
          if (room.revision > sent.revision || room.ack_action_id === sent.id) {
            pending = null;
          } else {
            const status = await service.actionStatus(room.id, sent.id);
            if (pending === sent && status === 'rejected') {
              pending = null;
              error = 'El anfitrión rechazó ese movimiento.';
            }
          }
        }
        notify();
        if (!closed && connected && room.host_uid === uid) {
          const advanced = await processHostRoom(service, room, members, () => !closed && connected);
          if (advanced) dirty = true;
        }
      }
    } catch (reason) {
      error = roomError(reason);
      notify();
    } finally {
      working = false;
    }
  }

  function changed() {
    dirty = true;
    void refresh();
  }

  const stop = service.watch(roomId, changed, (isConnected) => {
    connected = isConnected;
    error = isConnected ? null : 'La conexión en directo con Supabase se interrumpió.';
    if (isConnected) changed();
    else notify();
  });

  async function lobbyOperation(request: () => Promise<void>) {
    if (closed || !connected || room?.status !== 'waiting' || lobbyBusy) return;
    lobbyBusy = true;
    error = null;
    notify();
    try {
      await request();
    } catch (reason) {
      error = roomError(reason);
    } finally {
      lobbyBusy = false;
      notify();
      changed();
    }
  }

  return {
    toggleReady() {
      const me = members.find((member) => member.uid === uid);
      if (me) void lobbyOperation(() => service.setReady(roomId, !me.ready));
    },
    start() {
      const players = lobbyPlayerCount(members);
      if (room?.host_uid === uid && players) {
        void lobbyOperation(() => service.activate(roomId, createGame(seed(), 'humans', players)));
      }
    },
    async leaveLobby() {
      if (room?.status === 'waiting') await service.leaveLobby(roomId);
    },
    send(intent: RoomIntent): boolean {
      if (closed || !connected || !room || room.status !== 'active' || pending) return false;
      const target = room;
      const id = crypto.randomUUID();
      error = null;
      pending = { id, revision: target.revision };
      notify();
      void service.submit(target, id, intent).then(changed, (reason: unknown) => {
        if (closed) return;
        if (pending?.id === id) pending = null;
        error = roomError(reason);
        notify();
        changed();
      });
      return true;
    },
    close() {
      closed = true;
      stop();
    },
  };
}
