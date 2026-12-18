-- Bots occupy the seats after the humans. Only humans have membership and an Auth UID.
alter table public.rooms
  add column bot_count smallint not null default 0 check (bot_count between 0 and 3),
  add column last_roll jsonb,
  add column started_at timestamptz,
  add column deadline_at timestamptz,
  drop constraint rooms_status_check,
  add check (status in ('waiting', 'active', 'suspended', 'finished'));
alter table public.room_members
  add column connected boolean not null default true,
  add column last_seen timestamptz not null default now();
alter table public.actions alter column actor_uid drop not null;

update public.rooms set started_at = updated_at where snapshot is not null;
update public.rooms set deadline_at = now() + interval '30 seconds' where status = 'active';

create or replace function public.chaos_join_room(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  room public.rooms%rowtype;
  occupied integer;
begin
  if actor is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into room from public.rooms where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if chaos_private.is_member(room.id) then return room.id; end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  -- Leaving the lobby compacts the human seats in ascending order.
  select count(*) into occupied from public.room_members where room_id = room.id;
  if occupied + room.bot_count >= room.capacity then raise exception 'ROOM_FULL'; end if;
  insert into public.room_members (room_id, uid, seat) values (room.id, actor, occupied);
  return room.id;
end;
$$;

create function public.chaos_set_bots(p_room_id uuid, p_count integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or not chaos_private.is_host(p_room_id) then raise exception 'HOST_REQUIRED'; end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  if p_count is null or p_count < 0 or
     p_count + (select count(*) from public.room_members where room_id = room.id) > room.capacity
  then raise exception 'ROOM_FULL'; end if;
  update public.rooms set bot_count = p_count, updated_at = clock_timestamp() where id = room.id;
end;
$$;

create or replace function public.chaos_activate_room(p_room_id uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  humans integer;
  ready_count integer;
  occupied integer;
  started timestamptz;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or not chaos_private.is_host(p_room_id) then raise exception 'HOST_REQUIRED'; end if;
  if room.status <> 'waiting' then raise exception 'ROOM_STARTED'; end if;
  started := clock_timestamp();
  select count(*), count(*) filter (where ready and connected and last_seen > started - interval '12 seconds')
    into humans, ready_count from public.room_members where room_id = room.id;
  occupied := humans + room.bot_count;
  if occupied < 2 or occupied > room.capacity or humans <> ready_count then raise exception 'LOBBY_NOT_READY'; end if;
  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->'version' is distinct from '1'::jsonb
    or p_snapshot->'revision' is distinct from '0'::jsonb
    or p_snapshot->>'phase' is distinct from 'PRE_ROLL'
    or p_snapshot->'currentSeat' is distinct from '0'::jsonb
    or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
  then raise exception 'BAD_SNAPSHOT'; end if;
  if jsonb_array_length(p_snapshot->'players') <> occupied or exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') with ordinality as players(player, ord)
    where player->'seat' is distinct from to_jsonb(ord - 1)
      or player->>'kind' is distinct from (case when ord <= humans then 'human' else 'bot' end)
  ) then raise exception 'BAD_SNAPSHOT'; end if;

  update public.rooms set status = 'active', capacity = occupied, snapshot = p_snapshot,
    started_at = started, updated_at = started, deadline_at = started + interval '30 seconds'
  where id = room.id;
end;
$$;

-- Serialise elections, renewals, voluntary departures and action commits on the same row.
create function public.chaos_presence(p_room_id uuid, p_connected boolean) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  stamp timestamptz;
  successor uuid;
  host_alive boolean;
begin
  select * into room from public.rooms where id = p_room_id for update;
  if not found or not chaos_private.is_member(p_room_id) then raise exception 'MEMBER_REQUIRED'; end if;
  stamp := clock_timestamp();
  if room.status = 'finished' then return stamp; end if;
  if p_connected is null then raise exception 'BAD_PRESENCE'; end if;

  update public.room_members set connected = false, ready = false
  where room_id = room.id and connected and last_seen <= stamp - interval '12 seconds';
  -- A late heartbeat cannot silently restore the old host's expired lease.
  select connected into host_alive from public.room_members where room_id = room.id and uid = room.host_uid;
  update public.room_members set connected = p_connected, last_seen = stamp,
    ready = ready and p_connected where room_id = room.id and uid = auth.uid();

  if host_alive and (p_connected or auth.uid() <> room.host_uid) and room.status <> 'suspended'
  then return stamp; end if;
  select uid into successor from public.room_members
    where room_id = room.id and connected
    order by (uid = room.host_uid), joined_at, seat limit 1;
  if successor is null then
    if room.status = 'active' then
      update public.rooms set status = 'suspended' where id = room.id;
    end if;
    return stamp;
  end if;

  update public.rooms set host_uid = successor, epoch = room.epoch + 1,
    status = case when room.status = 'suspended' then 'active' else room.status end
    where id = room.id;
  update public.actions set epoch = room.epoch + 1
    where room_id = room.id and epoch = room.epoch and base_revision = room.revision and status = 'pending';
  return stamp;
end;
$$;

create or replace function public.chaos_submit_action(
  p_room_id uuid, p_action_id uuid, p_epoch integer, p_base_revision integer, p_payload jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  room public.rooms%rowtype;
  actor_seat smallint;
  phase text;
begin
  select * into room from public.rooms where id = p_room_id for update;
  select seat into actor_seat from public.room_members
    where room_id = p_room_id and uid = actor and connected and last_seen > clock_timestamp() - interval '12 seconds';
  if not found then raise exception 'MEMBER_REQUIRED'; end if;
  if exists (select 1 from public.actions where room_id = p_room_id and action_id = p_action_id) then
    raise exception 'ACTION_DUPLICATE';
  end if;
  if room.status <> 'active' then raise exception 'ROOM_INACTIVE'; end if;
  if p_epoch is distinct from room.epoch or p_base_revision is distinct from room.revision then
    raise exception 'STALE_ACTION';
  end if;
  if room.deadline_at <= clock_timestamp() then raise exception 'TURN_EXPIRED'; end if;
  if room.snapshot->'currentSeat' is distinct from to_jsonb(actor_seat) then raise exception 'WRONG_TURN'; end if;
  phase := room.snapshot->>'phase';
  if not coalesce((
    (p_payload = '{"type":"ROLL"}'::jsonb and phase = 'PRE_ROLL')
    or (
      p_payload->>'type' = 'MOVE' and phase = 'SELECT_MOVE'
      and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
      and p_payload - 'type' - 'pieceId' = '{}'::jsonb
    ) or (
      p_payload->>'type' = 'USE_ITEM' and phase = 'PRE_ROLL' and (
        (p_payload->>'item' = 'SHIELD' and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
          and p_payload - 'type' - 'item' - 'pieceId' = '{}'::jsonb)
        or (p_payload->>'item' = 'MINE' and jsonb_typeof(p_payload->'tileIndex') = 'number'
          and p_payload->>'tileIndex' ~ '^([0-9]|[1-5][0-9]|6[0-7])$'
          and p_payload - 'type' - 'item' - 'tileIndex' = '{}'::jsonb)
      )
    )
  ), false) then raise exception 'BAD_ACTION'; end if;
  if exists (
    select 1 from public.actions where room_id = p_room_id and epoch = p_epoch
      and base_revision = p_base_revision and status = 'pending'
  ) then raise exception 'ACTION_PENDING'; end if;
  insert into public.actions (room_id, action_id, actor_uid, base_revision, epoch, payload)
    values (p_room_id, p_action_id, actor, p_base_revision, p_epoch, p_payload);
end;
$$;

-- A null action id asks to commit an automatic turn. Pending human input always takes priority.
create or replace function public.chaos_resolve_action(
  p_room_id uuid, p_action_id uuid, p_epoch integer, p_base_revision integer, p_snapshot jsonb, p_events jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  room public.rooms%rowtype;
  request public.actions%rowtype;
  actor uuid;
  seat_index integer;
  stamp timestamptz;
  finished boolean;
begin
  select * into room from public.rooms where id = p_room_id for update;
  stamp := clock_timestamp();
  if not found or room.host_uid is distinct from auth.uid() or not exists (
    select 1 from public.room_members where room_id = room.id and uid = auth.uid()
      and connected and last_seen > stamp - interval '12 seconds'
  ) then raise exception 'HOST_REQUIRED'; end if;
  if room.status <> 'active' or room.epoch is distinct from p_epoch or room.revision is distinct from p_base_revision
  then raise exception 'STALE_ACTION'; end if;
  seat_index := (room.snapshot->>'currentSeat')::integer;
  select uid into actor from public.room_members where room_id = room.id and seat = seat_index;
  select * into request from public.actions where room_id = room.id and epoch = room.epoch
    and base_revision = room.revision and status = 'pending' for update;

  if p_action_id is null then
    if found then raise exception 'ACTION_PENDING'; end if;
    if actor is not null and stamp < room.deadline_at then raise exception 'TURN_RUNNING'; end if;
    if p_snapshot is null then raise exception 'BAD_SNAPSHOT'; end if;
    insert into public.actions (room_id, action_id, actor_uid, base_revision, epoch, payload)
      values (room.id, gen_random_uuid(), actor, room.revision, room.epoch,
        jsonb_build_object('type', case when actor is null then 'BOT' else 'TIMEOUT' end))
      returning * into request;
  else
    if not found or request.action_id <> p_action_id then raise exception 'ACTION_NOT_PENDING'; end if;
    if request.actor_uid is distinct from actor then raise exception 'WRONG_TURN'; end if;
    if p_snapshot is null then
      update public.actions set status = 'rejected' where room_id = room.id and action_id = request.action_id;
      return;
    end if;
  end if;

  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->'version' is distinct from room.snapshot->'version'
    or p_snapshot->'revision' is distinct from to_jsonb(room.revision + 1)
    or coalesce(p_snapshot->>'phase', '') not in ('PRE_ROLL', 'SELECT_MOVE', 'FINISHED')
    or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
    or jsonb_array_length(p_snapshot->'players') <> room.capacity
    or jsonb_typeof(p_events) is distinct from 'array'
    or exists (
      select 1 from jsonb_array_elements(p_snapshot->'players') with ordinality as players(player, ord)
      where player->'seat' is distinct from to_jsonb(ord - 1)
        or player->>'kind' is distinct from room.snapshot->'players'->(ord::integer - 1)->>'kind'
        or player->>'color' is distinct from room.snapshot->'players'->(ord::integer - 1)->>'color'
    )
  then raise exception 'BAD_SNAPSHOT'; end if;
  finished := p_snapshot->>'phase' = 'FINISHED';
  update public.rooms set snapshot = p_snapshot, events = p_events, ack_action_id = request.action_id,
    last_roll = coalesce(jsonb_path_query_first(p_events, '$[*] ? (@.type == "DICE_ROLLED")'), room.last_roll),
    revision = room.revision + 1, status = case when finished then 'finished' else 'active' end,
    updated_at = stamp, deadline_at = case
      when finished then null
      when request.payload->>'type' = 'USE_ITEM' then room.deadline_at
      else stamp + interval '30 seconds' end
  where id = room.id;
  update public.actions set status = 'accepted' where room_id = room.id and action_id = request.action_id;
end;
$$;

-- One match per room. Public aliases are random and independent of Auth identifiers.
create table chaos_private.aliases (
  uid uuid primary key references auth.users(id) on delete cascade,
  alias text not null unique default upper(encode(extensions.gen_random_bytes(6), 'hex'))
);
revoke all on chaos_private.aliases from public, anon, authenticated;
create table public.results (
  match_id uuid not null,
  room_id uuid not null references public.rooms(id),
  uid uuid not null references auth.users(id) on delete cascade,
  seat smallint not null,
  won boolean not null,
  finished smallint not null check (finished between 0 and 4),
  created_at timestamptz not null default now(),
  primary key (match_id, uid)
);
alter table public.results enable row level security;
revoke all on public.results from public, anon, authenticated;
grant select on public.results to authenticated;
create policy read_own_results on public.results for select to authenticated using (uid = (select auth.uid()));

create function public.chaos_record_result(p_room_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  room public.rooms%rowtype;
  actor_seat smallint;
  player jsonb;
  completed integer;
begin
  select seat into actor_seat from public.room_members where room_id = p_room_id and uid = actor;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;
  select * into strict room from public.rooms where id = p_room_id;
  if room.status <> 'finished' or room.snapshot->>'phase' is distinct from 'FINISHED' then
    raise exception 'ROOM_NOT_FINISHED';
  end if;
  player := room.snapshot->'players'->actor_seat::integer;
  if player->>'kind' is distinct from 'human' then raise exception 'MEMBER_REQUIRED'; end if;
  select count(*) into completed from jsonb_array_elements(player->'pieces') piece where piece->>'progress' = 'FINISH';
  insert into chaos_private.aliases (uid) values (actor) on conflict (uid) do nothing;
  insert into public.results (match_id, room_id, uid, seat, won, finished)
    values (room.id, room.id, actor, actor_seat, room.snapshot->>'winner' = player->>'color', completed)
    on conflict (match_id, uid) do nothing;
end;
$$;

create function public.chaos_ranking()
returns table (alias text, games bigint, wins bigint, finished bigint, mine boolean)
language sql stable security definer set search_path = ''
as $$
  select a.alias, count(*), count(*) filter (where r.won), sum(r.finished), coalesce(r.uid = auth.uid(), false)
  from public.results r join chaos_private.aliases a using (uid)
  group by r.uid, a.alias order by 3 desc, 4 desc, 2 asc, 1 limit 100;
$$;

revoke all on function public.chaos_set_bots(uuid, integer), public.chaos_presence(uuid, boolean),
  public.chaos_record_result(uuid), public.chaos_ranking() from public, anon, authenticated;
grant execute on function public.chaos_set_bots(uuid, integer), public.chaos_presence(uuid, boolean),
  public.chaos_record_result(uuid), public.chaos_ranking() to authenticated;
grant execute on function public.chaos_ranking() to anon;
notify pgrst, 'reload schema';
