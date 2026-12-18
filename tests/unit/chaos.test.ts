import { describe, expect, it } from 'vitest';
import { tileAt } from '../../src/core/board';
import { chooseBotAction } from '../../src/core/bots';
import { globalEvent } from '../../src/core/effects';
import { changePiece, changePlayer, pieceById } from '../../src/core/movement';
import { drawUniform, nextUint32, rollDie } from '../../src/core/rng';
import { applyAction, createGame, legalActions } from '../../src/core/rules';
import { standings } from '../../src/core/standings';
import { BOX_ITEMS, type Action, type DomainEvent, type GameState, type Item, type Piece, type PieceId, type Progress } from '../../src/core/types';

function setup(seed: number, red: Progress[] = [], yellow: Progress[] = [], item: Item | null = null): GameState {
  const state = createGame(seed);
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player, inventory: player.seat === 0 ? item : null,
      pieces: player.pieces.map((piece) => ({
        ...piece, progress: [red, yellow][player.seat]?.[piece.slot] ?? piece.progress,
      })),
    })),
  };
}

function edit(state: GameState, id: PieceId, fields: Partial<Piece>) {
  return changePiece(state, { ...pieceById(state, id), ...fields });
}

function accept(state: GameState, action: Action) {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

function move(state: GameState) {
  const actor = state.currentSeat;
  const rolled = accept(state, { type: 'ROLL', actor });
  return accept(rolled.state, { type: 'MOVE', actor, pieceId: state.players[actor]!.pieces[0]!.id });
}

function reject(state: GameState, action: Action) {
  const before = structuredClone(state);
  expect(applyAction(state, action).ok).toBe(false);
  expect(state).toEqual(before);
}

describe('casillas avanzadas y presión en las cajas', () => {
  it('intercambia posiciones globales sin activar la bomba de destino ni afectar a un rival en seguro', () => {
    const { state, events } = move(setup(3, [7], [3, 8, 70]));
    expect(pieceById(state, 'red:0').progress).toBe(20);
    expect(pieceById(state, 'yellow:0').progress).toBe(63);
    expect(state.stats.effects).toMatchObject({ swap: 1, bomb: 0 });
    expect(events.map((e) => e.type)).toEqual(['PIECE_MOVED', 'TILE_EFFECT', 'PIECE_MOVED', 'PIECE_MOVED']);
    expect(state.stats.captures).toBe(0);
  });

  it('descarta el intercambio con escudo en cualquiera de las fichas sin gastar escudo ni sorteo', () => {
    for (const id of ['red:0', 'yellow:0'] as const) {
      const result = move(edit(setup(3, [7], [3]), id, { shieldExpiry: 2 }));
      expect(result.state.rngState).toBe(rollDie(3).state);
      expect(pieceById(result.state, id).shieldExpiry).toBe(2);
      expect(pieceById(result.state, 'red:0').progress).toBe(12);
      expect(result.events.at(-1)).toMatchObject({ blocked: 'unavailable' });
    }
  });

  it('roba un único objeto y omite el sorteo sin víctima o con inventario lleno', () => {
    const empty = setup(3, [24]);
    const stocked = changePlayer(empty, { ...empty.players[1]!, inventory: 'PORTAL' });
    const stolen = move(stocked).state;
    expect(stolen.players.map((p) => p.inventory)).toEqual(['PORTAL', null, null, null]);
    for (const state of [empty, changePlayer(stocked, { ...stocked.players[0]!, inventory: 'MINE' })]) {
      const after = move(state).state;
      expect(after.rngState).toBe(rollDie(3).state);
      expect(after.players.map((p) => p.inventory)).toEqual(state.players.map((p) => p.inventory));
    }
  });

  it('protege al aterrizar y una mina neutral resuelta primero anula el escudo de la casilla', () => {
    const state = setup(3, [27]);
    expect(pieceById(move(state).state, 'red:0').shieldExpiry).toBe(2);
    const mined = move({ ...state, mines: [{ owner: null, tileIndex: 32 }] }).state;
    expect(pieceById(mined, 'red:0')).toMatchObject({ progress: 26, shieldExpiry: null });
    expect(mined.mines).toEqual([]);
    expect(mined.stats.effects).toMatchObject({ shield: 0, mine: 1 });
  });

  it('resuelve Caos y la quinta ronda por separado y solo al terminar el turno', () => {
    const base = edit(setup(3), 'blue:0', { progress: 27 });
    const state = { ...base, round: 5, currentSeat: 3, turnCounters: [5, 5, 5, 5] };
    const result = move(state);
    expect(result.events.filter((e) => e.type === 'GLOBAL_EVENT').map((e) => e.source)).toEqual(['tile', 'round']);
    expect(result.state.round).toBe(6);
    expect(result.state.stats.effects.chaos).toBe(1);
    const blocked = move({ ...state, mines: [{ owner: null, tileIndex: 15 }] });
    expect(blocked.events.filter((e) => e.type === 'GLOBAL_EVENT').map((e) => e.source)).toEqual(['round']);
  });

  it('usa los ocho objetos con 19 puntos de distancia y la ayuda exacta con 20', () => {
    const pool = (distance: number) => {
      const items = new Set<Item | null>();
      for (let seed = 0; seed < 100; seed++) {
        const base = setup(seed, [10 - rollDie(seed).value], [10 + distance]);
        const green = edit(base, 'green:0', { progress: 15 });
        const blue = edit(green, 'blue:0', { progress: 16 });
        items.add(move(blue).state.players[0]!.inventory);
      }
      return items;
    };
    expect(pool(19)).toEqual(new Set(BOX_ITEMS));
    expect(pool(20)).toEqual(new Set(['SHIELD', 'DOUBLE_TURN', 'PORTAL', 'TRICK_DIE']));
  });
});

describe('eventos globales y desempates', () => {
  it('reemplaza las tres minas neutrales sin repetir, cubrir fichas, seguros o minas personales', () => {
    let state: GameState = { ...setup(4, [1, 2]), mines: [{ owner: 'red', tileIndex: 3 }, { owner: null, tileIndex: 4 }] };
    for (const seed of [4, 5]) {
      state = globalEvent({ ...state, rngState: seed }, 'round', []);
      expect(state.mines).toHaveLength(4);
      expect(state.mines[0]).toEqual({ owner: 'red', tileIndex: 3 });
      expect(new Set(state.mines.map((m) => m.tileIndex)).size).toBe(4);
      for (const mine of state.mines.slice(1)) {
        expect(mine.owner).toBeNull();
        expect(tileAt(mine.tileIndex).kind).not.toBe('safe');
        expect([1, 2, 3]).not.toContain(mine.tileIndex);
      }
    }
  });

  it('invierte solo los portales fijos hasta el evento siguiente', () => {
    const reversed = globalEvent(setup(2, [1]), 'round', []);
    expect(reversed.portalDirection).toBe(-1);
    expect(pieceById(move({ ...reversed, rngState: 3 }).state, 'red:0').progress).toBe(2);
    expect(globalEvent({ ...reversed, rngState: 2 }, 'tile', []).portalDirection).toBe(1);
  });

  it('procesa por id, sin captura ni encadenamiento, incluso con trampa, escudo o seguro', () => {
    const state = edit(setup(1, [1, 3, 8, 66], [68, 'FINISH']), 'red:2', { trapExpiry: 1, shieldExpiry: 2 });
    const events: DomainEvent[] = [];
    const next = globalEvent({ ...state, mines: [{ owner: null, tileIndex: 10 }] }, 'round', events);
    expect(next.players[0]!.pieces.map((p) => p.progress)).toEqual([1, 5, 10, 66]);
    expect(next.players[1]!.pieces).toEqual(state.players[1]!.pieces);
    expect(next.mines).toHaveLength(1);
    expect(next.stats.effects.box).toBe(0);
    expect(next.stats.captures).toBe(0);
    expect(pieceById(next, 'red:2')).toMatchObject({ shieldExpiry: 2, trapExpiry: 1 });
    expect(events.filter((e) => e.type === 'PIECE_MOVED').map((e) => e.pieceId)).toEqual(['red:1', 'red:2']);
  });

  it('prioriza terminadas y orden de color para el líder, invierte el orden para el último y respeta el empate total', () => {
    expect(standings(setup(0, [36, 38], ['FINISH'])).leader.seat).toBe(1);
    expect(standings(setup(0, [1], [1])).leader.seat).toBe(0);
    expect(standings(setup(0, [1], [1])).last.seat).toBe(3);
    expect(globalEvent(setup(0), 'round', []).players.some((p) => p.skipNext)).toBe(false);
  });

  it('salta una sola vez, contabiliza el turno y caduca estados sin tirar', () => {
    const initial = edit(setup(0, [], [31]), 'yellow:0', { trapExpiry: 1, shieldExpiry: 1 });
    const once = globalEvent(initial, 'tile', []);
    const twice = globalEvent({ ...once, rngState: 0 }, 'round', []);
    const result = accept({ ...twice, rngState: 1 }, { type: 'ROLL', actor: 0 });
    expect(result.state).toMatchObject({ currentSeat: 2, turnCounters: [1, 1, 1, 0],
      stats: { rolls: 1, turns: 2, skippedTurns: 1 } });
    expect(result.state.players[1]!.skipNext).toBe(false);
    expect(pieceById(result.state, 'yellow:0')).toMatchObject({ trapExpiry: null, shieldExpiry: null });
  });

  it('si el turno robado marca al propio líder, conserva la tirada extra y salta el siguiente turno base', () => {
    const result = move(setup(2, [9]));
    expect(result.state).toMatchObject({ currentSeat: 0, extraUsed: true });
    expect(result.state.players[0]!.skipNext).toBe(true);
    let state = accept(result.state, { type: 'TIMEOUT', actor: 0 }).state;
    expect(state.stats.extraRolls).toBe(1);
    while (state.round === 1 && state.revision < 30) state = accept(state, { type: 'TIMEOUT', actor: state.currentSeat }).state;
    expect(state).toMatchObject({ round: 2, currentSeat: 1, stats: { skippedTurns: 1 } });
  });
});

describe('objetos, acciones y bots', () => {
  const die = { type: 'USE_ITEM', actor: 0, item: 'TRICK_DIE' } as const;
  const double = { type: 'USE_ITEM', actor: 0, item: 'DOUBLE_TURN' } as const;
  const swap = { type: 'USE_ITEM', actor: 0, item: 'SWAP', pieceId: 'red:0', targetId: 'yellow:0' } as const;
  const portal = { type: 'USE_ITEM', actor: 0, item: 'PORTAL', pieceId: 'red:0', delta: 4 } as const;
  const magnet = { type: 'USE_ITEM', actor: 0, item: 'MAGNET', targetId: 'yellow:0' } as const;
  const sabotage = { type: 'USE_ITEM', actor: 0, item: 'SABOTAGE', targetSeat: 1 } as const;

  it('reserva una sola tirada incluso con seis y sin movimientos, y después impide otro objeto', () => {
    for (const seed of [1, 2]) {
      const initial = setup(seed, [], [], 'DOUBLE_TURN');
      expect(chooseBotAction(initial)).toEqual(double);
      const used = accept(initial, double).state;
      reject(used, double);
      const first = accept(used, { type: 'ROLL', actor: 0 }).state;
      expect(first).toMatchObject({ extraUsed: true, extraPending: false, currentSeat: 0 });
      const second = accept(first, { type: 'ROLL', actor: 0 }).state;
      const after = second.phase === 'SELECT_MOVE' ? accept(second, { type: 'TIMEOUT', actor: 0 }).state : second;
      expect(after).toMatchObject({ currentSeat: 1, stats: { extraRolls: 1 } });
    }
  });

  it('genera dos valores una sola vez, permite elegir solo por índice y agota el plazo con el primero', () => {
    const initial = setup(2, [], [], 'TRICK_DIE');
    expect(chooseBotAction(initial)).toEqual(die);
    const choice = accept(initial, die).state;
    expect(choice).toMatchObject({ phase: 'ROLL_CHOICE', dieOptions: [6, 5], itemUsed: true });
    expect(legalActions(choice)).toEqual([
      { type: 'CHOOSE_DIE', actor: 0, index: 0 }, { type: 'CHOOSE_DIE', actor: 0, index: 1 },
    ]);
    expect(choice.rngState).toBe(rollDie(rollDie(2).state).state);
    reject(choice, die);
    reject(choice, { type: 'ROLL', actor: 0 });
    reject(choice, { type: 'CHOOSE_DIE', actor: 0, index: 2 } as unknown as Action);
    reject(initial, { type: 'CHOOSE_DIE', actor: 0, index: 0 });
    const first = accept(choice, { type: 'TIMEOUT', actor: 0 });
    expect(first).toEqual(accept(JSON.parse(JSON.stringify(choice)), { type: 'CHOOSE_DIE', actor: 0, index: 0 }));
    expect(first.state).toMatchObject({ extraUsed: true, rngState: choice.rngState, dieOptions: null });
    const best = chooseBotAction(choice)!;
    expect(best).toEqual({ type: 'CHOOSE_DIE', actor: 0, index: 1 });
    const second = accept(choice, best).state;
    expect(second).toMatchObject({ phase: 'SELECT_MOVE', dice: 5, extraUsed: false, rngState: choice.rngState });
    expect(chooseBotAction({ ...choice, dieOptions: [3, 3] })).toMatchObject({ index: 0 });
  });

  it('intercambia con un rival atrapado y rechaza fichas propias bloqueadas, protegidas o seguras', () => {
    const initial = edit(setup(1, [1], [3], 'SWAP'), 'yellow:0', { trapExpiry: 1 });
    expect(chooseBotAction(initial)).toEqual(swap);
    const used = accept(initial, swap).state;
    expect(pieceById(used, 'red:0').progress).toBe(20);
    expect(pieceById(used, 'yellow:0')).toMatchObject({ progress: 52, trapExpiry: 1 });
    expect(used.stats.effects.bomb).toBe(0);
    for (const fields of [{ trapExpiry: 1 }, { shieldExpiry: 2 }, { progress: 8 }]) {
      reject(edit(initial, 'red:0', fields), swap);
    }
    reject(edit(initial, 'yellow:0', { shieldExpiry: 1 }), swap);
    expect(chooseBotAction(setup(3, [44], [1], 'SWAP'))?.type).toBe('ROLL');
  });

  it('el portal portátil captura sin resolver mina ni bomba, no cruza los extremos ni mueve fichas bloqueadas', () => {
    const base = setup(3, [16], [3], 'PORTAL');
    const initial = { ...base, mines: [{ owner: null, tileIndex: 20 }] };
    expect(chooseBotAction(initial)).toEqual(portal);
    const used = accept(initial, portal).state;
    expect(used.stats).toMatchObject({ captures: 1, effects: { mine: 0, bomb: 0 } });
    expect(used.mines).toEqual(initial.mines);
    expect(pieceById(used, 'yellow:0').progress).toBe('HOME');
    expect(pieceById(used, 'red:0').progress).toBe(20);
    reject(edit(initial, 'red:0', { trapExpiry: 1 }), portal);
    reject(edit(initial, 'red:0', { progress: 65 }), portal);
    reject(edit(initial, 'red:0', { progress: 3 }), { ...portal, delta: -4 });
    reject(edit(initial, 'yellow:0', { shieldExpiry: 1 }), portal);
    const backwards = setup(1, [67], [], 'PORTAL');
    expect(chooseBotAction(backwards)?.type).toBe('ROLL');
    expect(pieceById(accept(backwards, { ...portal, delta: -4 }).state, 'red:0').progress).toBe(63);
  });

  it('el imán retrocede al objetivo en su recorrido sin capturas, ni efecto fijo ni salto de borde', () => {
    const initial = setup(1, [16], [5], 'MAGNET');
    expect(chooseBotAction(initial)).toEqual(magnet);
    const used = accept(initial, magnet).state;
    expect(pieceById(used, 'yellow:0').progress).toBe(3);
    expect(used.stats.effects.bomb).toBe(0);
    reject(edit(initial, 'yellow:0', { shieldExpiry: 1 }), magnet);
    reject(edit(initial, 'red:1', { progress: 20 }), magnet);
    reject(edit(initial, 'red:0', { progress: 15 }), magnet);
    reject(edit(initial, 'yellow:0', { progress: 1 }), magnet);
    reject(setup(1, [24], [8], 'MAGNET'), magnet);
  });

  it('el bot sabotea al líder solo si lleva objeto y el intento inválido conserva el inventario', () => {
    const initial = setup(1, [1], [55], 'SABOTAGE');
    reject(initial, sabotage);
    const stocked = changePlayer(initial, { ...initial.players[1]!, inventory: 'MINE' });
    expect(chooseBotAction(stocked)).toEqual(sabotage);
    reject(stocked, { ...sabotage, targetSeat: 0 });
    const after = accept(stocked, sabotage).state;
    expect(after.players.every((player) => player.inventory === null)).toBe(true);
    expect(after.players.map((p) => p.pieces)).toEqual(stocked.players.map((p) => p.pieces));
    expect(chooseBotAction(edit(stocked, 'red:0', { progress: 60 }))?.type).toBe('ROLL');
  });
});

describe('sorteos y reproducción', () => {
  it('rechaza tamaños inválidos y descarta el intervalo incompleto', () => {
    for (const size of [0, -1, 1.5, 2 ** 32 + 1, NaN]) expect(() => drawUniform(0, size)).toThrow(RangeError);
    const first = nextUint32(1);
    expect(first.value).toBeGreaterThanOrEqual(0x80000001);
    const second = nextUint32(first.state);
    expect(second.value).toBeLessThan(0x80000001);
    expect(drawUniform(1, 0x80000001)).toEqual(second);
  });

  it('reproduce desde el historial una partida completa, incluidas las elecciones, sin leer el azar futuro', () => {
    let state = createGame(49, 'bots');
    const actions: Action[] = [];
    while (!state.winner && actions.length < 4000) {
      const action = chooseBotAction(state)!;
      if (state.phase !== 'SELECT_MOVE') expect(chooseBotAction({ ...state, rngState: 42 })).toEqual(action);
      actions.push(action);
      state = accept(state, action).state;
    }
    expect(state.winner).not.toBeNull();
    expect(state.stats.skippedTurns).toBeGreaterThan(0);
    const history: Action[] = JSON.parse(JSON.stringify(actions));
    expect(history.reduce((s, action) => accept(s, action).state, createGame(49, 'bots'))).toEqual(state);
  });
});

describe('reglas compartidas por los cuatro colores', () => {
  it.each([0, 1, 2, 3])('plaza %i sale con cinco, entra en su corredor y debe terminar con tirada exacta', (actor) => {
    const initial = { ...createGame(3), currentSeat: actor, turnCounters: [1, 1, 1, 1] };
    const piece = initial.players[actor]!.pieces[0]!;
    const noFive = accept({ ...initial, rngState: 1 }, { type: 'ROLL', actor });
    expect(noFive.state.currentSeat).toBe((actor + 1) % 4);
    expect(pieceById(move(initial).state, piece.id).progress).toBe(0);
    const entered = move(edit({ ...initial, rngState: 5 }, piece.id, { progress: 67 }));
    expect(pieceById(entered.state, piece.id).progress).toBe(68);
    const blocked = edit(initial, piece.id, { progress: 70 });
    const exact = move(blocked);
    expect(pieceById(exact.state, piece.id).progress).toBe('FINISH');
    const excess = accept({ ...blocked, rngState: 2 }, { type: 'ROLL', actor });
    expect(excess.state.legalChoices).toHaveLength(0);
    expect(excess.state.extraUsed).toBe(true);
    const next = accept({ ...excess.state, rngState: 2 }, { type: 'ROLL', actor });
    expect(next.state.currentSeat).toBe((actor + 1) % 4);
  });

  it('un seis de la última plaza aplaza el evento de ronda hasta completar su extra', () => {
    const last = { ...createGame(2, 'humans', 2), round: 5, turnCounters: [5, 5], currentSeat: 1 };
    const first = accept(last, { type: 'ROLL', actor: 1 });
    expect(first.state.round).toBe(5);
    expect(first.events.some((event) => event.type === 'GLOBAL_EVENT')).toBe(false);
    const extra = accept({ ...first.state, rngState: 1 }, { type: 'ROLL', actor: 1 });
    expect(extra.state.round).toBe(6);
    expect(extra.events.filter((event) => event.type === 'GLOBAL_EVENT')).toHaveLength(1);
  });

  it('el escudo bloquea la trampa sin renovar su duración y no se consume al usar un portal', () => {
    const trap = edit(setup(3, [8]), 'red:0', { shieldExpiry: 2 });
    expect(pieceById(move(trap).state, 'red:0')).toMatchObject({ trapExpiry: null, shieldExpiry: null });
    const portal = edit(trap, 'red:0', { progress: 1 });
    expect(pieceById(move(portal).state, 'red:0')).toMatchObject({ progress: 10, shieldExpiry: 2 });
  });
});
