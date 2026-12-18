import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { BOX_ITEMS } from '../../src/core/types';
import { applyAction } from '../../src/core/rules';
import { chooseBotAction } from '../../src/core/bots';
import { createClientController, type RoomView } from '../../src/net/client-controller';
import { createRoomGame, intentFor } from '../../src/net/protocol';
import { createRoomService } from '../../src/net/room-service';

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

test('dos identidades y un bot completan una partida por Realtime', {
  timeout: 600_000, skip: !url || !key,
}, async (t) => {
  const host = createRoomService(url!, key!);
  const guest = createRoomService(url!, key!);
  const [first, second] = await Promise.all([host.identity(), guest.identity()]);
  assert.notEqual(first, second);
  const id = await host.create(3);
  const { room } = await host.read(id);
  await guest.join(room.code);
  await assert.rejects(guest.setBots(id, 1), { message: 'HOST_REQUIRED' });
  await assert.rejects(host.setBots(id, 2), { message: 'ROOM_FULL' });
  await host.setBots(id, 1);
  await host.setReady(id, true);
  // Both human seats together use all eight items in this replay.
  const seed = 379;
  const initial = createRoomGame(seed, 3, 1);
  await assert.rejects(host.activate(id, initial), { message: 'LOBBY_NOT_READY' });
  await guest.setReady(id, true);
  await assert.rejects(guest.activate(id, initial), { message: 'HOST_REQUIRED' });
  await host.activate(id, initial);
  await assert.rejects(guest.recordResult(id), { message: 'ROOM_NOT_FINISHED' });
  const active = (await host.read(id)).room;
  await assert.rejects(host.resolve(active, null, initial, []), { message: 'TURN_RUNNING' });
  const views: RoomView[] = [];
  const controllers = [host, guest].map((service, seat) =>
    createClientController(service, seat === 0 ? first : second, id, () => seed, (view) => {
      views[seat] = view;
    }));
  t.after(() => controllers.forEach((controller) => controller.close()));

  // Choose legal inputs for the human seats. Both clients use the live network path,
  // including real heartbeats, host timers, bot decisions and result writes.
  let sent = -1;
  const itemTypes = new Set<string>();
  let items = 0;
  let choices = 0;
  let choiceDeadline: string | null = null;
  let itemDeadline: string | null = null;
  let previous = -1;
  let lastProgress = Date.now();
  while (!views[0]?.resultSaved || !views[1]?.resultSaved) {
    await delay(25);
    for (const view of views) assert.ok(!view?.error, view?.error ?? '');
    const state = views[0]?.room?.snapshot;
    if (!state) continue;
    if (choiceDeadline && state.revision === sent + 1) {
      assert.equal(state.phase, 'ROLL_CHOICE');
      assert.ok(Date.parse(views[0]!.room!.deadline_at!) > Date.parse(choiceDeadline));
      choiceDeadline = null;
    }
    if (itemDeadline && state.revision === sent + 1) {
      assert.equal(views[0]!.room!.deadline_at, itemDeadline);
      itemDeadline = null;
    }
    if (previous !== state.revision) {
      previous = state.revision;
      lastProgress = Date.now();
    }
    assert.ok(Date.now() - lastProgress < 45_000, 'La partida dejó de avanzar en ' + previous);
    const seat = state.currentSeat;
    const turn = views[seat];
    if (state.winner || sent === state.revision || !turn?.connected || turn.pending
      || turn.room?.revision !== state.revision) continue;
    const intent = intentFor(chooseBotAction(state)!);
    assert.ok(intent);
    assert.ok(controllers[seat]!.send(intent));
    if (intent.type === 'USE_ITEM') {
      items++;
      itemTypes.add(intent.item);
      if (intent.item === 'TRICK_DIE') choiceDeadline = turn.room.deadline_at;
      else itemDeadline = turn.room.deadline_at;
    }
    if (intent.type === 'CHOOSE_DIE') choices++;
    sent = state.revision;
  }

  const final = views[0]!.room!.snapshot!;
  assert.ok(final.winner);
  assert.deepEqual(itemTypes, new Set(BOX_ITEMS));
  assert.ok(choices > 0);
  assert.ok(Object.values(final.stats.events).every((count) => count > 0));
  let replay = initial;
  while (!replay.winner && replay.revision < final.revision) {
    const result = applyAction(replay, chooseBotAction(replay)!);
    assert.ok(result.ok);
    replay = result.state;
  }
  assert.deepEqual(final, replay);
  assert.deepEqual(views[1]!.room!.snapshot, final);
  assert.ok(final.turnCounters[2]! > 1);
  await Promise.all([host.recordResult(id), guest.recordResult(id)]);
  for (const [seat, service] of [host, guest].entries()) {
    const rows = await service.ranking();
    const mine = rows.find((row) => row.mine);
    assert.equal(mine?.games, 1);
    assert.equal(mine.wins, Number(final.winner === final.players[seat]!.color));
    assert.equal(mine.finished, final.players[seat]!.pieces.filter((piece) => piece.progress === 'FINISH').length);
    assert.deepEqual(Object.keys(mine).sort(), ['alias', 'finished', 'games', 'mine', 'wins']);
  }
  const outsider = createClient(url!, key!);
  assert.equal((await outsider.auth.signInAnonymously()).error, null);
  const hidden = await outsider.from('results').select('*').eq('room_id', id);
  assert.equal(hidden.error, null);
  assert.deepEqual(hidden.data, []);
  const forged = await outsider.from('results').insert({ room_id: id, match_id: id, uid: first, seat: 0, won: true, finished: 4 });
  assert.equal(forged.error?.code, '42501');
  assert.equal((await outsider.rpc('chaos_record_result', { p_room_id: id })).error?.message, 'MEMBER_REQUIRED');
  t.diagnostic(`Revisión ${final.revision}, ganador ${final.winner}, objetos humanos ${items}, elecciones ${choices}`);
});

test('transfiere una solicitud pendiente exactamente una vez y suspende al quedar vacía', {
  timeout: 30_000, skip: !url || !key,
}, async () => {
  const host = createRoomService(url!, key!);
  const next = createRoomService(url!, key!);
  const last = createRoomService(url!, key!);
  const clients = [host, next, last];
  const uids = await Promise.all(clients.map((client) => client.identity()));
  const id = await host.create(3);
  const code = (await host.read(id)).room.code;
  await next.join(code);
  await last.join(code);
  await Promise.all(clients.map((client) => client.setReady(id, true)));
  const initial = createRoomGame(5, 3, 0);
  await host.activate(id, initial);
  const original = (await host.read(id)).room;
  const actionId = crypto.randomUUID();
  await host.submit(original, actionId, { type: 'ROLL' });
  await host.presence(id, false);
  const elected = (await next.read(id)).room;
  assert.equal(elected.host_uid, uids[1]);
  assert.equal(elected.epoch, 1);
  assert.equal(elected.deadline_at, original.deadline_at);
  assert.deepEqual(elected.snapshot, initial);
  assert.equal((await next.pending(elected))?.action_id, actionId);
  const result = applyAction(initial, { type: 'ROLL', actor: 0 });
  assert.ok(result.ok);
  await assert.rejects(host.resolve(original, actionId, result.state, result.events), { message: 'HOST_REQUIRED' });
  await assert.rejects(next.resolve(original, actionId, result.state, result.events), { message: 'STALE_ACTION' });
  const attempts = await Promise.allSettled([0, 1].map(() =>
    next.resolve(elected, actionId, result.state, result.events)));
  assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
  const after = (await last.read(id)).room;
  assert.equal(after.revision, 1);
  assert.deepEqual(after.last_roll, { type: 'DICE_ROLLED', seat: 0, value: 1 });
  assert.deepEqual(after.snapshot, result.state);
  await last.presence(id, false);
  await next.presence(id, false);
  assert.equal((await host.read(id)).room.status, 'suspended');
  await last.presence(id, true);
  const resumed = (await last.read(id)).room;
  assert.equal(resumed.host_uid, uids[2]);
  assert.equal(resumed.epoch, 2);
  assert.equal(resumed.status, 'active');
  assert.equal(resumed.deadline_at, after.deadline_at);
  assert.deepEqual(resumed.last_roll, after.last_roll);
  assert.deepEqual(resumed.snapshot, after.snapshot);
});

test('migra durante el dado trucado sin repetir el sorteo ni ampliar el plazo', {
  timeout: 45_000, skip: !url || !key,
}, async () => {
  const host = createRoomService(url!, key!);
  const guest = createRoomService(url!, key!);
  const [, uid] = await Promise.all([host.identity(), guest.identity()]);
  const id = await host.create(2);
  await guest.join((await host.read(id)).room.code);
  await Promise.all([host.setReady(id, true), guest.setReady(id, true)]);
  const initial = createRoomGame(1806, 2, 0);
  await host.activate(id, initial);
  let current = (await host.read(id)).room;
  while (current.revision < 13) {
    const state = current.snapshot!;
    const action = chooseBotAction(state)!;
    const service = state.currentSeat === 0 ? host : guest;
    const actionId = crypto.randomUUID();
    await service.submit(current, actionId, intentFor(action)!);
    const result = applyAction(state, action);
    assert.ok(result.ok);
    await host.resolve(current, actionId, result.state, result.events);
    current = (await guest.read(id)).room;
  }
  assert.equal(current.snapshot!.phase, 'ROLL_CHOICE');
  assert.deepEqual(current.snapshot!.dieOptions, [2, 4]);
  assert.equal(current.snapshot!.currentSeat, 1);
  await assert.rejects(guest.submit(current, crypto.randomUUID(), { type: 'ROLL' }), { message: 'BAD_ACTION' });
  await host.presence(id, false);
  const elected = (await guest.read(id)).room;
  assert.equal(elected.host_uid, uid);
  assert.equal(elected.epoch, current.epoch + 1);
  assert.equal(elected.deadline_at, current.deadline_at);
  assert.deepEqual(elected.snapshot, current.snapshot);
  const actionId = crypto.randomUUID();
  await guest.submit(elected, actionId, { type: 'CHOOSE_DIE', index: 1 });
  const result = applyAction(elected.snapshot!, { type: 'CHOOSE_DIE', actor: 1, index: 1 });
  assert.ok(result.ok);
  await guest.resolve(elected, actionId, result.state, result.events);
  const after = (await guest.read(id)).room;
  assert.equal(after.revision, 14);
  assert.equal(after.last_roll?.value, 4);
  assert.equal(after.snapshot!.rngState, current.snapshot!.rngState);
  assert.equal(after.snapshot!.dieOptions, null);
});
