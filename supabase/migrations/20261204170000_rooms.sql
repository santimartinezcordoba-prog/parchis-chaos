create extension if not exists pgcrypto with schema extensions;
create schema chaos_private;
grant usage on schema chaos_private to authenticated;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{4}$'),
  status text not null default 'waiting' check (status in ('waiting', 'active', 'finished')),
  host_uid uuid not null references auth.users (id) on delete cascade,
  capacity smallint not null check (capacity between 2 and 4),
  epoch integer not null default 0 check (epoch >= 0),
  revision integer not null default 0 check (revision >= 0),
  snapshot jsonb,
  events jsonb not null default '[]'::jsonb check (jsonb_typeof(events) = 'array'),
  ack_action_id uuid,
  updated_at timestamptz not null default now(),
  check ((status = 'waiting') = (snapshot is null))
);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  uid uuid not null references auth.users (id) on delete cascade,
  seat smallint not null check (seat between 0 and 3),
  joined_at timestamptz not null default now(),
  primary key (room_id, uid),
  unique (room_id, seat)
);

create table public.actions (
  room_id uuid not null references public.rooms (id) on delete cascade,
  action_id uuid not null,
  actor_uid uuid not null,
  base_revision integer not null check (base_revision >= 0),
  epoch integer not null check (epoch >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  primary key (room_id, action_id),
  foreign key (room_id, actor_uid) references public.room_members (room_id, uid) on delete cascade
);

create unique index actions_one_pending
  on public.actions (room_id, epoch, base_revision) where status = 'pending';

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.actions enable row level security;

revoke all on public.rooms, public.room_members, public.actions from anon, authenticated;
grant select on public.rooms, public.room_members, public.actions to authenticated;

create function chaos_private.is_member(target uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.room_members where room_id = target and uid = (select auth.uid())
  );
$$;

create function chaos_private.is_host(target uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.rooms where id = target and host_uid = (select auth.uid())
  ) and chaos_private.is_member(target);
$$;

revoke all on function chaos_private.is_member(uuid), chaos_private.is_host(uuid) from public;
grant execute on function chaos_private.is_member(uuid), chaos_private.is_host(uuid) to authenticated;

create policy rooms_read_members on public.rooms
  for select to authenticated using (chaos_private.is_member(id));
create policy members_read_members on public.room_members
  for select to authenticated using (chaos_private.is_member(room_id));
create policy actions_read_host_or_author on public.actions
  for select to authenticated using (actor_uid = (select auth.uid()) or chaos_private.is_host(room_id));

create function chaos_private.new_code() returns text
language plpgsql volatile set search_path = ''
as $$
declare
  result text := '';
  sample integer;
begin
  while length(result) < 4 loop
    sample := get_byte(extensions.gen_random_bytes(1), 0);
    if sample < 234 then
      result := result || chr(65 + sample % 26);
    end if;
  end loop;
  return result;
end;
$$;

revoke all on function chaos_private.new_code() from public;

create function public.chaos_create_room(p_capacity integer) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  new_room uuid;
begin
  if actor is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_capacity is null or p_capacity not between 2 and 4 then raise exception 'BAD_CAPACITY'; end if;
  for attempt in 1..16 loop
    insert into public.rooms (code, host_uid, capacity)
    values (chaos_private.new_code(), actor, p_capacity)
    on conflict (code) do nothing returning id into new_room;
    if new_room is not null then
      insert into public.room_members (room_id, uid, seat) values (new_room, actor, 0);
      return new_room;
    end if;
  end loop;
  raise exception 'NO_ROOM_CODE';
end;
$$;

create function public.chaos_join_room(p_code text) returns uuid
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
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  if exists (select 1 from public.room_members where room_id = room.id and uid = actor) then
    return room.id;
  end if;
  select slot into vacant
  from generate_series(0, room.capacity - 1) as slot
  where not exists (select 1 from public.room_members where room_id = room.id and seat = slot)
  order by slot limit 1;
  if vacant is null then raise exception 'ROOM_FULL'; end if;
  insert into public.room_members (room_id, uid, seat) values (room.id, actor, vacant);
  return room.id;
end;
$$;

create function public.chaos_activate_room(p_room_id uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
begin
  if not chaos_private.is_host(p_room_id) then raise exception 'HOST_REQUIRED'; end if;
  select * into strict room from public.rooms where id = p_room_id for update;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  if (select count(*) from public.room_members where room_id = room.id) <> room.capacity then
    raise exception 'ROOM_NOT_FULL';
  end if;
  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->'version' is distinct from '1'::jsonb
    or p_snapshot->'revision' is distinct from '0'::jsonb
    or p_snapshot->>'phase' is distinct from 'PRE_ROLL'
    or p_snapshot->'currentSeat' is distinct from '0'::jsonb
    or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
    or jsonb_array_length(p_snapshot->'players') <> room.capacity
  then raise exception 'BAD_SNAPSHOT'; end if;

  update public.rooms set status = 'active', snapshot = p_snapshot, updated_at = now() where id = room.id;
end;
$$;

create function public.chaos_submit_action(
  p_room_id uuid, p_action_id uuid, p_epoch integer, p_base_revision integer, p_payload jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  room public.rooms%rowtype;
  actor_seat smallint;
begin
  select seat into actor_seat from public.room_members where room_id = p_room_id and uid = actor;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;
  select * into strict room from public.rooms where id = p_room_id for update;
  if exists (select 1 from public.actions where room_id = p_room_id and action_id = p_action_id) then
    raise exception 'ACTION_DUPLICATE';
  end if;
  if room.status <> 'active' then raise exception 'ROOM_INACTIVE'; end if;
  if p_epoch is distinct from room.epoch or p_base_revision is distinct from room.revision then
    raise exception 'STALE_ACTION';
  end if;
  if room.snapshot->'currentSeat' is distinct from to_jsonb(actor_seat) then raise exception 'WRONG_TURN'; end if;
  if not coalesce((
    (p_payload = '{"type":"ROLL"}'::jsonb and room.snapshot->>'phase' = 'PRE_ROLL')
    or (
      jsonb_typeof(p_payload) = 'object' and p_payload->>'type' = 'MOVE'
      and jsonb_typeof(p_payload->'pieceId') = 'string'
      and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
      and p_payload - 'type' - 'pieceId' = '{}'::jsonb
      and room.snapshot->>'phase' = 'SELECT_MOVE'
    )
  ), false) then raise exception 'BAD_ACTION'; end if;
  if exists (
    select 1 from public.actions
    where room_id = p_room_id and epoch = p_epoch and base_revision = p_base_revision and status = 'pending'
  ) then raise exception 'ACTION_PENDING'; end if;
  insert into public.actions (room_id, action_id, actor_uid, base_revision, epoch, payload)
    values (p_room_id, p_action_id, actor, p_base_revision, p_epoch, p_payload);
end;
$$;

create function public.chaos_resolve_action(
  p_room_id uuid, p_action_id uuid, p_epoch integer, p_base_revision integer, p_snapshot jsonb, p_events jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  request public.actions%rowtype;
  actor_seat smallint;
begin
  if not chaos_private.is_host(p_room_id) then raise exception 'HOST_REQUIRED'; end if;
  select * into strict room from public.rooms where id = p_room_id for update;
  if room.status <> 'active' or room.epoch is distinct from p_epoch or room.revision is distinct from p_base_revision then
    raise exception 'STALE_ACTION';
  end if;
  select * into request from public.actions where room_id = p_room_id and action_id = p_action_id for update;
  if not found or request.status <> 'pending'
    or request.epoch <> room.epoch or request.base_revision <> room.revision
  then raise exception 'ACTION_NOT_PENDING'; end if;

  if p_snapshot is null then
    update public.actions set status = 'rejected' where room_id = room.id and action_id = request.action_id;
    return;
  end if;

  select seat into strict actor_seat from public.room_members where room_id = room.id and uid = request.actor_uid;
  if room.snapshot->'currentSeat' is distinct from to_jsonb(actor_seat) then raise exception 'WRONG_TURN'; end if;
  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->'version' is distinct from room.snapshot->'version'
    or p_snapshot->'revision' is distinct from to_jsonb(room.revision + 1)
    or coalesce(p_snapshot->>'phase', '') not in ('PRE_ROLL', 'SELECT_MOVE', 'FINISHED')
    or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
    or jsonb_array_length(p_snapshot->'players') <> room.capacity
    or jsonb_typeof(p_events) is distinct from 'array'
  then raise exception 'BAD_SNAPSHOT'; end if;

  update public.rooms
  set snapshot = p_snapshot,
      events = p_events,
      ack_action_id = request.action_id,
      revision = room.revision + 1,
      status = case when p_snapshot->>'phase' = 'FINISHED' then 'finished' else 'active' end,
      updated_at = now()
  where id = room.id;
  update public.actions set status = 'accepted' where room_id = room.id and action_id = request.action_id;
end;
$$;

revoke all on function public.chaos_create_room(integer), public.chaos_join_room(text),
  public.chaos_activate_room(uuid, jsonb), public.chaos_submit_action(uuid, uuid, integer, integer, jsonb),
  public.chaos_resolve_action(uuid, uuid, integer, integer, jsonb, jsonb) from public, anon, authenticated;

grant execute on function public.chaos_create_room(integer), public.chaos_join_room(text),
  public.chaos_activate_room(uuid, jsonb), public.chaos_submit_action(uuid, uuid, integer, integer, jsonb),
  public.chaos_resolve_action(uuid, uuid, integer, integer, jsonb, jsonb) to authenticated;

alter publication supabase_realtime add table public.rooms, public.room_members, public.actions;
