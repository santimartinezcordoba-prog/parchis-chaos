-- Add the new rule fields to existing games without advancing the RNG, deadline or revision.
update public.rooms r
set snapshot = snapshot || jsonb_build_object(
  'dieOptions', null, 'extraPending', false, 'portalDirection', 1,
  'players', (
    select jsonb_agg(player || '{"skipNext":false}'::jsonb order by ord)
    from jsonb_array_elements(r.snapshot->'players') with ordinality as players(player, ord)
  ),
  'stats', (snapshot->'stats') || jsonb_build_object(
    'skippedTurns', 0,
    'events', '{"BOMB_RAIN":0,"REVERSE_PORTALS":0,"STEAL_TURN":0,"GLOBAL_MOVE":0}'::jsonb,
    'effects', (snapshot->'stats'->'effects') || '{"swap":0,"steal":0,"chaos":0,"shield":0}'::jsonb
  )
)
where snapshot is not null and not (snapshot ? 'portalDirection');

-- A client can choose an index or a legal target, never a roll value or the actor.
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
    or (phase = 'ROLL_CHOICE' and p_payload in (
      '{"type":"CHOOSE_DIE","index":0}'::jsonb, '{"type":"CHOOSE_DIE","index":1}'::jsonb
    ))
    or (
      p_payload->>'type' = 'MOVE' and phase = 'SELECT_MOVE'
      and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
      and p_payload - 'type' - 'pieceId' = '{}'::jsonb
    ) or (
      p_payload->>'type' = 'USE_ITEM' and phase = 'PRE_ROLL' and (
        (p_payload->>'item' in ('DOUBLE_TURN', 'TRICK_DIE') and p_payload - 'type' - 'item' = '{}'::jsonb)
        or (p_payload->>'item' = 'SWAP'
          and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
          and p_payload->>'targetId' ~ '^(red|yellow|green|blue):[0-3]$'
          and p_payload - 'type' - 'item' - 'pieceId' - 'targetId' = '{}'::jsonb)
        or (p_payload->>'item' = 'PORTAL'
          and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
          and p_payload->'delta' in ('4'::jsonb, '-4'::jsonb)
          and p_payload - 'type' - 'item' - 'pieceId' - 'delta' = '{}'::jsonb)
        or (p_payload->>'item' = 'MAGNET' and p_payload->>'targetId' ~ '^(red|yellow|green|blue):[0-3]$'
          and p_payload - 'type' - 'item' - 'targetId' = '{}'::jsonb)
        or (p_payload->>'item' = 'SABOTAGE' and p_payload->'targetSeat' in ('0'::jsonb, '1'::jsonb, '2'::jsonb, '3'::jsonb)
          and p_payload - 'type' - 'item' - 'targetSeat' = '{}'::jsonb)
        or (p_payload->>'item' = 'SHIELD' and p_payload->>'pieceId' ~ '^(red|yellow|green|blue):[0-3]$'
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
    or coalesce(p_snapshot->>'phase', '') not in ('PRE_ROLL', 'ROLL_CHOICE', 'SELECT_MOVE', 'FINISHED')
    or (p_snapshot->>'phase' = 'ROLL_CHOICE' and (
      jsonb_typeof(p_snapshot->'dieOptions') is distinct from 'array'
      or jsonb_array_length(p_snapshot->'dieOptions') <> 2
      or exists (select 1 from jsonb_array_elements(p_snapshot->'dieOptions') die
        where jsonb_typeof(die) <> 'number' or die::text !~ '^[1-6]$')
    ))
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
      when request.payload->>'type' = 'USE_ITEM' and p_snapshot->>'phase' = 'PRE_ROLL' then room.deadline_at
      else stamp + interval '30 seconds' end
  where id = room.id;
  update public.actions set status = 'accepted' where room_id = room.id and action_id = request.action_id;
end;
$$;
