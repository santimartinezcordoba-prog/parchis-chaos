import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DomainEvent, GameState } from '../core/types';
import type { ActionStatus, Member, PendingAction, RankingRow, Room, RoomIntent, SeatCapacity } from './protocol';

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  AUTH_REQUIRED: 'Abre una sesión anónima para jugar en red.',
  ROOM_NOT_FOUND: 'No se encontró una sala con ese código.',
  ROOM_STARTED: 'Esa sala ya ha empezado.',
  ROOM_FULL: 'La sala está llena.',
  NO_ROOM_CODE: 'No se pudo reservar un código. Intenta crear otra sala.',
  WRONG_TURN: 'Ahora juega el otro color.',
  ACTION_DUPLICATE: 'La acción ya se envió.',
  ACTION_PENDING: 'Ya hay una acción pendiente para este turno.',
  STALE_ACTION: 'La sala avanzó. Espera al siguiente estado.',
  LOBBY_NOT_READY: 'Hace falta un mínimo de dos jugadores y que todos estén listos.',
  HOST_REQUIRED: 'Solo el anfitrión puede iniciar la partida.',
  TURN_EXPIRED: 'El plazo del turno ha terminado.',
  MEMBER_REQUIRED: 'No se encontró tu plaza en esta sala.',
  ROOM_INACTIVE: 'La sala no está activa.',
};

export function roomError(error: unknown): string {
  const message = error instanceof Error ? error.message
    : error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return ERROR_MESSAGES[message] ?? 'No se pudo completar la operación con Supabase.';
}

export function createRoomService(url: string, key: string) {
  const client = createClient(url, key, { realtime: { disconnectOnEmptyChannelsAfterMs: 0 } });

  async function rpc(name: string, args: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  return {
    async identity(): Promise<string> {
      const current = await client.auth.getSession();
      if (current.error) throw current.error;
      if (current.data.session) return current.data.session.user.id;
      const { data, error } = await client.auth.signInAnonymously();
      if (error) throw error;
      if (!data.session) throw new Error('AUTH_REQUIRED');
      return data.session.user.id;
    },
    async create(capacity: SeatCapacity): Promise<string> {
      return await rpc('chaos_create_room', { p_capacity: capacity }) as string;
    },
    async join(code: string): Promise<string> {
      return await rpc('chaos_join_room', { p_code: code }) as string;
    },
    async read(id: string): Promise<{ room: Room; members: readonly Member[] }> {
      const [room, members] = await Promise.all([
        client.from('rooms').select('id,code,status,host_uid,capacity,bot_count,last_roll,started_at,updated_at,deadline_at,epoch,revision,snapshot,events,ack_action_id')
          .eq('id', id).single(),
        client.from('room_members').select('uid,seat,ready,connected').eq('room_id', id).order('seat'),
      ]);
      if (room.error) throw room.error;
      if (members.error) throw members.error;
      return { room: room.data as Room, members: members.data as Member[] };
    },
    async presence(id: string, connected: boolean): Promise<number> {
      const stamp = await rpc('chaos_presence', { p_room_id: id, p_connected: connected });
      return Date.parse(stamp);
    },
    async setBots(id: string, count: number) {
      await rpc('chaos_set_bots', { p_room_id: id, p_count: count });
    },
    async recordResult(id: string) {
      await rpc('chaos_record_result', { p_room_id: id });
    },
    async ranking(): Promise<RankingRow[]> {
      return await rpc('chaos_ranking', {}) as RankingRow[];
    },
    async setReady(id: string, ready: boolean) {
      await rpc('chaos_set_ready', { p_room_id: id, p_ready: ready });
    },
    async leaveLobby(id: string) {
      await rpc('chaos_leave_lobby', { p_room_id: id });
    },
    async activate(id: string, snapshot: GameState) {
      await rpc('chaos_activate_room', { p_room_id: id, p_snapshot: snapshot });
    },
    async pending(room: Room): Promise<PendingAction | null> {
      const { data, error } = await client.from('actions')
        .select('action_id,actor_uid,epoch,base_revision,payload')
        .eq('room_id', room.id).eq('epoch', room.epoch).eq('base_revision', room.revision)
        .eq('status', 'pending').maybeSingle();
      if (error) throw error;
      return data as PendingAction | null;
    },
    async actionStatus(roomId: string, actionId: string): Promise<ActionStatus | null> {
      const { data, error } = await client.from('actions')
        .select('status').eq('room_id', roomId).eq('action_id', actionId).maybeSingle();
      if (error) throw error;
      return (data?.status ?? null) as ActionStatus | null;
    },
    async submit(room: Room, actionId: string, intent: RoomIntent) {
      await rpc('chaos_submit_action', {
        p_room_id: room.id, p_epoch: room.epoch, p_base_revision: room.revision,
        p_action_id: actionId, p_payload: intent,
      });
    },
    async resolve(room: Room, actionId: string | null, snapshot: GameState | null, events: readonly DomainEvent[]) {
      await rpc('chaos_resolve_action', {
        p_room_id: room.id, p_action_id: actionId, p_epoch: room.epoch, p_base_revision: room.revision,
        p_snapshot: snapshot, p_events: events,
      });
    },
    watch(roomId: string, changed: () => void, connection: (connected: boolean) => void) {
      return watch(client, roomId, changed, connection);
    },
  };
}

function watch(client: SupabaseClient, roomId: string, changed: () => void, connection: (connected: boolean) => void) {
  const channel = client.channel(`chaos-room:${roomId}`)
    .on('postgres_changes', { schema: 'public', event: 'UPDATE', table: 'rooms', filter: `id=eq.${roomId}` }, changed)
    .on('postgres_changes', { schema: 'public', event: 'INSERT', table: 'room_members', filter: `room_id=eq.${roomId}` }, changed)
    .on('postgres_changes', { schema: 'public', event: 'UPDATE', table: 'room_members', filter: `room_id=eq.${roomId}` }, changed)
    .on('postgres_changes', { schema: 'public', event: 'INSERT', table: 'actions', filter: `room_id=eq.${roomId}` }, changed)
    .on('postgres_changes', { schema: 'public', event: 'UPDATE', table: 'actions', filter: `room_id=eq.${roomId}` }, changed)
    .subscribe((status) => connection(status === 'SUBSCRIBED'));
  return () => { void client.removeChannel(channel); };
}

export type RoomService = ReturnType<typeof createRoomService>;
