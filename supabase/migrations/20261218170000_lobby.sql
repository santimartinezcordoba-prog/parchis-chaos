-- Session 6: explicit readiness and a host-controlled start.
alter table public.room_members add column ready boolean not null default false;

create or replace function public.chaos_join_room(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  room public.rooms%rowtype;
  vacant smallint;
begin
  if actor is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into room from public.rooms where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  -- The same anonymous identity may re-enter its existing seat after a reload.
  if exists (select 1 from public.room_members where room_id = room.id and uid = actor) then
    return room.id;
  end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  select slot into vacant
  from generate_series(0, room.capacity - 1) as slot
  where not exists (select 1 from public.room_members where room_id = room.id and seat = slot)
  order by slot limit 1;
  if vacant is null then raise exception 'ROOM_FULL'; end if;
  insert into public.room_members (room_id, uid, seat) values (room.id, actor, vacant);
  return room.id;
end;
$$;

create function public.chaos_set_ready(p_room_id uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or not chaos_private.is_member(p_room_id) then raise exception 'MEMBER_REQUIRED'; end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  if p_ready is null then raise exception 'BAD_READY'; end if;
  update public.room_members set ready = p_ready where room_id = p_room_id and uid = auth.uid();
end;
$$;

create function public.chaos_leave_lobby(p_room_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  former_seat smallint;
  remaining record;
  successor uuid;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or room.status <> 'waiting' then return; end if;
  delete from public.room_members where room_id = p_room_id and uid = auth.uid() returning seat into former_seat;
  if not found then return; end if;

  select uid into successor from public.room_members where room_id = p_room_id order by joined_at, seat limit 1;
  if successor is null then
    delete from public.rooms where id = p_room_id;
    return;
  end if;
  -- Update one seat at a time in ascending order to preserve uniqueness.
  for remaining in
    select uid, seat from public.room_members where room_id = p_room_id and seat > former_seat order by seat
  loop
    update public.room_members set seat = remaining.seat - 1 where room_id = p_room_id and uid = remaining.uid;
  end loop;
  -- Wake remaining clients via the filtered room subscription, including when
  -- departure removed the last seat and no other membership row was updated.
  update public.rooms
  set host_uid = case when host_uid = auth.uid() then successor else host_uid end, updated_at = clock_timestamp()
  where id = p_room_id;
end;
$$;

create or replace function public.chaos_activate_room(p_room_id uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  occupied integer;
  ready_count integer;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or not chaos_private.is_host(p_room_id) then raise exception 'HOST_REQUIRED'; end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  select count(*), count(*) filter (where ready) into occupied, ready_count
  from public.room_members where room_id = room.id;
  if occupied < 2 or occupied <> ready_count then raise exception 'LOBBY_NOT_READY'; end if;

  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->'version' is distinct from '1'::jsonb
    or p_snapshot->'revision' is distinct from '0'::jsonb
    or p_snapshot->>'phase' is distinct from 'PRE_ROLL'
    or p_snapshot->'currentSeat' is distinct from '0'::jsonb
    or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
  then raise exception 'BAD_SNAPSHOT'; end if;
  if jsonb_array_length(p_snapshot->'players') <> occupied
    or exists (
      select 1 from jsonb_array_elements(p_snapshot->'players') with ordinality as players(player, ord)
      where player->'seat' is distinct from to_jsonb(ord - 1)
        or player->>'kind' is distinct from 'human'
    )
  then raise exception 'BAD_SNAPSHOT'; end if;

  -- During a match, capacity is the number of seats in the immutable roster.
  update public.rooms set status = 'active', capacity = occupied, snapshot = p_snapshot, updated_at = clock_timestamp()
  where id = room.id;
end;
$$;

revoke all on function public.chaos_set_ready(uuid, boolean), public.chaos_leave_lobby(uuid) from public, anon, authenticated;
grant execute on function public.chaos_set_ready(uuid, boolean), public.chaos_leave_lobby(uuid) to authenticated;
