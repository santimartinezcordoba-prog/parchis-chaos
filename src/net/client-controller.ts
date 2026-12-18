import { automaticAt, processHostRoom } from './host-controller';
import { createRoomGame, lobbyPlayerCount, type Member, type Room, type RoomIntent } from './protocol';
import { roomError, type RoomService } from './room-service';

export type RoomView = Readonly<{
  room: Room | null;
  members: readonly Member[];
  seat: number | null;
  host: boolean;
  connected: boolean;
  pending: boolean;
  lobbyBusy: boolean;
  serverOffset: number;
  resultSaved: boolean;
  error: string | null;
}>;

export function createClientController(
  service: RoomService, uid: string, roomId: string, seed: () => number, onView: (view: RoomView) => void,
) {
  let room: Room | null = null;
  let members: readonly Member[] = [];
  let subscribed = false;
  let connected = false;
  let serverOffset = 0;
  let error: string | null = null;
  let pending: { id: string; revision: number } | null = null;
  let lobbyBusy = false;
  let dirty = false;
  let working = false;
  let closed = false;
  let resultSaved = false;
  let wakeup: ReturnType<typeof setTimeout> | undefined;
  let pulse: Promise<void> | undefined;
  const active = () => !closed && connected;

  function notify() {
    if (!closed) onView({
      room, members, connected, pending: pending !== null, lobbyBusy, serverOffset, resultSaved, error,
      seat: members.find((member) => member.uid === uid)?.seat ?? null,
      host: room?.host_uid === uid,
    });
  }

  async function reconcile(sent: NonNullable<typeof pending>, current: Room) {
    if (current.revision > sent.revision || current.ack_action_id === sent.id) {
      pending = null;
      return;
    }
    const status = await service.actionStatus(current.id, sent.id);
    if (pending === sent && status === 'rejected') {
      pending = null;
      error = 'El anfitrión rechazó ese movimiento.';
    }
  }

  async function refresh() {
    if (working || !active()) return;
    working = true;
    try {
      while (dirty && active()) {
        dirty = false;
        const read = await service.read(roomId);
        if (!active()) break;
        clearTimeout(wakeup);
        room = read.room;
        members = read.members;
        if (pending) await reconcile(pending, room);
        notify();
        if (room.status === 'finished' && !resultSaved) {
          await service.recordResult(roomId);
          resultSaved = true;
          error = null;
          notify();
        }
        if (active() && room.host_uid === uid && room.status === 'active') {
          const advanced = await processHostRoom(service, room, members, active, Date.now() + serverOffset);
          if (advanced) dirty = true;
          else if (active()) {
            const wait = automaticAt(room) - Date.now() - serverOffset;
            wakeup = setTimeout(changed, Math.max(50, wait + 30));
          }
        }
      }
    } catch (reason) {
      // A simultaneous election, new input or an early timer requires a fresh read.
      const message = (reason as { message?: string })?.message;
      if (message && ['STALE_ACTION', 'ACTION_PENDING', 'ACTION_NOT_PENDING', 'TURN_RUNNING', 'HOST_REQUIRED'].includes(message)) {
        if (active()) wakeup = setTimeout(changed, 150);
      } else {
        error = roomError(reason);
        notify();
      }
    } finally {
      working = false;
    }
  }

  function changed() {
    dirty = true;
    void refresh();
  }

  async function heartbeat() {
    const start = Date.now();
    try {
      const stamp = await service.presence(roomId, true);
      if (closed || !subscribed) return;
      serverOffset = stamp - (start + Date.now()) / 2;
      if (!connected) error = null;
      connected = true;
      changed();
    } catch (reason) {
      connected = false;
      error = roomError(reason);
      notify();
    }
  }

  function renew() {
    if (closed || !subscribed || pulse || resultSaved) return;
    pulse = heartbeat().finally(() => { pulse = undefined; });
  }

  const interval = setInterval(renew, 3000);
  const stop = service.watch(roomId, changed, (isConnected) => {
    subscribed = isConnected;
    if (subscribed) renew();
    else {
      connected = false;
      error = 'La conexión en directo con Supabase se interrumpió.';
      notify();
    }
  });

  async function lobbyOperation(request: () => Promise<void>) {
    if (!active() || room?.status !== 'waiting' || lobbyBusy) return;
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

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(wakeup);
    clearInterval(interval);
    stop();
  }

  return {
    toggleReady() {
      const me = members.find((member) => member.uid === uid);
      if (me) void lobbyOperation(() => service.setReady(roomId, !me.ready));
    },
    setBots(count: number) {
      if (room?.host_uid === uid) void lobbyOperation(() => service.setBots(roomId, count));
    },
    start() {
      if (room?.host_uid !== uid) return;
      const bots = room.bot_count;
      const players = lobbyPlayerCount(members, bots);
      if (players) void lobbyOperation(() => service.activate(roomId, createRoomGame(seed(), players, bots)));
    },
    async leaveLobby() {
      if (room?.status === 'waiting') await service.leaveLobby(roomId);
    },
    async depart() {
      clearInterval(interval);
      await pulse;
      try {
        await service.presence(roomId, false);
      } finally {
        close();
      }
    },
    send(intent: RoomIntent): boolean {
      if (!active() || !room || room.status !== 'active' || pending) return false;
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
    close,
  };
}
