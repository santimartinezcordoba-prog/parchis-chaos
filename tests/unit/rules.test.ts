import { describe, expect, it } from 'vitest';
import { BOARD_COLORS } from '../../src/core/board';
import { chooseBotAction } from '../../src/core/bots';
import { rollDie } from '../../src/core/rng';
import { applyAction, createGame, legalActions } from '../../src/core/rules';
import type { Action, GameState, Item, Piece, Progress } from '../../src/core/types';

function accept(state: GameState, action: Action) {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

function withPieces(seed: number, red: readonly Progress[], yellow: readonly Progress[] = []): GameState {
  const initial = createGame(seed);
  return {
    ...initial,
    players: initial.players.map((player) => {
      const fixture = player.color === 'red' ? red : player.color === 'yellow' ? yellow : [];
      return {
        ...player,
        pieces: player.pieces.map((piece) => ({ ...piece, progress: fixture[piece.slot] ?? piece.progress })),
      };
    }),
  };
}

const roll = (actor = 0): Action => ({ type: 'ROLL', actor });

describe('estado y turnos de la sesión 3', () => {
  it('inicia con 16 fichas identificables en las cuatro casas', () => {
    const initial = createGame(0);
    expect(initial.players.map(({ color }) => color)).toEqual(BOARD_COLORS);
    expect(initial.players.map(({ pieces }) => pieces.length)).toEqual([4, 4, 4, 4]);
    const pieces = initial.players.flatMap((player) => player.pieces);
    expect(new Set(pieces.map(({ id }) => id)).size).toBe(16);
    expect(pieces.every(({ progress }) => progress === 'HOME')).toBe(true);
    expect(initial).toMatchObject({ round: 1, revision: 0, currentSeat: 0, phase: 'PRE_ROLL' });
    expect(legalActions(initial)).toEqual([roll()]);
  });

  it('permite sacar cualquiera de las cuatro fichas con un 5', () => {
    const first = accept(createGame(3), roll());
    expect(first.state).toMatchObject({ dice: 5, phase: 'SELECT_MOVE', revision: 1 });
    expect(first.state.legalChoices).toEqual([
      { pieceId: 'red:0', to: 0 }, { pieceId: 'red:1', to: 0 },
      { pieceId: 'red:2', to: 0 }, { pieceId: 'red:3', to: 0 },
    ]);
    const result = accept(first.state, { type: 'MOVE', actor: 0, pieceId: 'red:2' });
    expect(result.events).toEqual([{ type: 'PIECE_MOVED', pieceId: 'red:2', from: 'HOME', path: [0], cause: 'dice' }]);
    expect(result.state.players[0]!.pieces[2]!.progress).toBe(0);
    expect(result.state).toMatchObject({ currentSeat: 1, revision: 2, phase: 'PRE_ROLL', dice: null });
    expect(result.state.rngState).toBe(first.state.rngState);
  });

  it('también puede avanzar cinco con una ficha que ya esté en el tablero', () => {
    const first = accept(withPieces(3, [8]), roll());
    expect(first.state.legalChoices).toContainEqual({ pieceId: 'red:0', to: 13 });
    expect(first.state.legalChoices).toContainEqual({ pieceId: 'red:1', to: 0 });
  });

  it('consume las tiradas sin movimiento y avanza la ronda al completar los cuatro turnos', () => {
    let state = createGame(1);
    const dice: number[] = [];
    for (const seat of [0, 1, 2, 2, 3]) {
      const result = accept(state, roll(seat));
      state = result.state;
      const event = result.events[0]!;
      if (event.type === 'DICE_ROLLED') dice.push(event.value);
      expect(state.phase).toBe('PRE_ROLL');
      expect(state.legalChoices).toEqual([]);
    }
    expect(dice).toEqual([2, 4, 6, 6, 4]);
    expect(state).toMatchObject({ currentSeat: 0, round: 2, revision: 5, stats: { extraRolls: 1, turns: 4 } });
  });

  it('excluye destinos ocupados al comparar coordenadas comunes y privadas por separado', () => {
    const common = accept(withPiece(withPieces(1, [0], [53]), 1, 0, { shieldExpiry: 2 }), roll());
    expect(common.state.legalChoices).toEqual([]);
    const corridor = accept(withPieces(2, [68, 74]), roll());
    expect(corridor.state.legalChoices).toEqual([]);
    const start = accept(withPieces(3, [0]), roll());
    expect(start.state.legalChoices).toContainEqual({ pieceId: 'red:0', to: 5 });
    expect(start.state.legalChoices).toContainEqual({ pieceId: 'red:1', to: 0 });
  });

  it('publica cada nodo atravesado al pasar del anillo al corredor', () => {
    const rolled = accept(withPieces(3, [65]), roll());
    const moved = accept(rolled.state, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
    expect(moved.events).toEqual([{ type: 'PIECE_MOVED', pieceId: 'red:0', from: 65, path: [66, 67, 68, 69, 70], cause: 'dice' }]);
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(70);
  });

  it('llega a meta con el número exacto y no vuelve a ofrecer una ficha terminada', () => {
    const rolled = accept(withPieces(3, [70, 'FINISH']), roll());
    expect(rolled.state.legalChoices).toContainEqual({ pieceId: 'red:0', to: 'FINISH' });
    expect(rolled.state.legalChoices.some(({ pieceId }) => pieceId === 'red:1')).toBe(false);
    const moved = accept(rolled.state, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
    expect(moved.events).toEqual([{
      type: 'PIECE_MOVED', pieceId: 'red:0', from: 70, path: [71, 72, 73, 74, 'FINISH'], cause: 'dice',
    }]);
    expect(moved.state.players[0]!.pieces.map(({ progress }) => progress)).toEqual(['FINISH', 'FINISH', 'HOME', 'HOME']);
  });

  it('rechaza un avance que sobrepasa la meta', () => {
    const { state } = accept(withPieces(3, [71, 'FINISH', 'FINISH', 'FINISH']), roll());
    expect(state.legalChoices).toEqual([]);
    expect(state.players[0]!.pieces[0]!.progress).toBe(71);
    expect(state.currentSeat).toBe(1);
  });

  it('rechaza acciones fuera de fase o turno conservando estado y RNG', () => {
    const before = createGame(3);
    const unchanged = structuredClone(before);
    expect(applyAction(before, roll(1))).toEqual({ ok: false, reason: 'wrong-actor' });
    expect(applyAction(before, { type: 'MOVE', actor: 0, pieceId: 'red:0' }))
      .toEqual({ ok: false, reason: 'wrong-phase' });
    expect(before).toEqual(unchanged);

    const { state } = accept(before, roll());
    const frozen = structuredClone(state);
    expect(applyAction(state, roll())).toEqual({ ok: false, reason: 'wrong-phase' });
    expect(applyAction(state, { type: 'MOVE', actor: 0, pieceId: 'yellow:0' }))
      .toEqual({ ok: false, reason: 'illegal-move' });
    expect(state).toEqual(frozen);
  });

  it('reproduce el mismo resultado al restaurar la semilla y el historial de acciones', () => {
    const actions: readonly Action[] = [
      roll(), { type: 'MOVE', actor: 0, pieceId: 'red:0' }, roll(1), roll(2), roll(3), roll(),
    ];
    const replay = (initial: GameState) => actions.reduce((state, action) => accept(state, action).state, initial);
    const initial = createGame(3);
    expect(replay(initial)).toEqual(replay(JSON.parse(JSON.stringify(initial))));
    expect(replay(initial).revision).toBe(6);
    expect(initial.revision).toBe(0);
  });
});

it('genera las seis caras en un flujo reproducible con estado serializable', () => {
  function sequence(seed: number) {
    return Array.from({ length: 48 }, () => {
      const draw = rollDie(seed);
      seed = draw.state;
      return draw.value;
    });
  }
  expect(sequence(3)).toEqual(sequence(3));
  expect(sequence(3).slice(0, 5)).toEqual([5, 4, 3, 4, 5]);
  expect(new Set(sequence(3))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
});

function withPiece(state: GameState, seat: number, slot: number, update: Partial<Piece>): GameState {
  return {
    ...state,
    players: state.players.map((player) => player.seat !== seat ? player : {
      ...player, pieces: player.pieces.map((piece) => piece.slot === slot ? { ...piece, ...update } : piece),
    }),
  };
}

function withItem(state: GameState, inventory: Item): GameState {
  return { ...state, players: state.players.map((player) => player.seat === state.currentSeat ? { ...player, inventory } : player) };
}

function moveRed(state: GameState) {
  const rolled = accept(state, roll()).state;
  return accept(rolled, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
}

describe('hito local, capturas y efectos', () => {
  it('captura al aterrizar y devuelve al rival a casa sin sus estados', () => {
    const initial = withPiece(withPieces(3, [14], [2]), 1, 0, { trapExpiry: 2 });
    const moved = moveRed(initial);
    expect(moved.events.map(({ type }) => type)).toEqual(['PIECE_MOVED', 'PIECE_CAPTURED']);
    expect(moved.state.players[1]!.pieces[0]).toMatchObject({ progress: 'HOME', trapExpiry: null, shieldExpiry: null });
    expect(moved.state.stats.captures).toBe(1);
  });

  it('comparte seguros con fichas rivales y propias sin capturar', () => {
    const initial = withPieces(3, ['HOME', 0], [51]);
    const moved = moveRed(initial);
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(0);
    expect(moved.state.players[1]!.pieces[0]!.progress).toBe(51);
    expect(moved.events.map(({ type }) => type)).toEqual(['PIECE_MOVED']);
  });

  it('limita el retroceso de bomba al principio del recorrido', () => {
    const moved = moveRed(withPieces(0, [0]));
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(0);
    expect(moved.events).toContainEqual({
      type: 'PIECE_MOVED', pieceId: 'red:0', from: 3, path: [2, 1, 0], cause: 'bomb',
    });
  });

  it('respeta la ocupación al aplicar un retroceso', () => {
    const moved = moveRed(withPieces(0, [17, 14]));
    expect(moved.events).toContainEqual({ type: 'TILE_EFFECT', effect: 'bomb', pieceId: 'red:0', blocked: 'destination' });
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(20);
  });

  it('activa el portal sin encadenar la caja o mina de destino y captura si procede', () => {
    const initial = { ...withPieces(3, [1], [61]), mines: [{ owner: 'yellow', tileIndex: 10 }] as const };
    const moved = moveRed(initial);
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(10);
    expect(moved.state.players[0]!.inventory).toBeNull();
    expect(moved.state.mines).toEqual(initial.mines);
    expect(moved.state.players[1]!.pieces[0]!.progress).toBe('HOME');
    expect(moved.state.stats.effects).toMatchObject({ portal: 1, mine: 0, box: 0 });
  });

  it('aplica ambos signos de portal dentro del recorrido común', () => {
    const yellow = { ...withPieces(3, [], [1]), currentSeat: 1, turnCounters: [1, 1, 0, 0] };
    const rolled = accept(yellow, roll(1)).state;
    const moved = accept(rolled, { type: 'MOVE', actor: 1, pieceId: 'yellow:0' });
    expect(moved.events).toContainEqual({
      type: 'PIECE_MOVED', pieceId: 'yellow:0', from: 6, path: [5, 4, 3, 2], cause: 'portal',
    });

    const edge = withPiece(withPieces(3, []), 3, 0, { progress: 52 });
    const blue = { ...edge, currentSeat: 3, turnCounters: [1, 1, 1, 1] };
    const blueRoll = accept(blue, roll(3)).state;
    const blueMove = accept(blueRoll, { type: 'MOVE', actor: 3, pieceId: 'blue:0' });
    expect(blueMove.state.players[3]!.pieces[0]!.progress).toBe(61);
    expect(blueMove.state.stats.effects.portal).toBe(1);
  });

  it('entrega uno de los dos objetos sin volver a tirar el RNG si el inventario está lleno', () => {
    const stocked = withItem(withPieces(3, [5]), 'SHIELD');
    const before = accept(stocked, roll()).state;
    const after = accept(before, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
    expect(after.state.rngState).toBe(before.rngState);
    expect(after.state.players[0]!.inventory).toBe('SHIELD');
    expect(after.events.some(({ type }) => type === 'ITEM_FOUND')).toBe(false);

    const opened = moveRed(withPieces(3, [5]));
    expect(['SHIELD', 'MINE']).toContain(opened.state.players[0]!.inventory);
    expect(opened.events.some(({ type }) => type === 'ITEM_FOUND')).toBe(true);
  });

  it('consume una mina ajena antes de la bomba fija y el escudo absorbe solo una vez', () => {
    const initial = withPiece(withPieces(0, [0]), 0, 0, { shieldExpiry: 2 });
    const moved = moveRed({ ...initial, mines: [{ owner: 'yellow', tileIndex: 3 }] });
    expect(moved.state.mines).toEqual([]);
    expect(moved.state.players[0]!.pieces[0]).toMatchObject({ progress: 3, shieldExpiry: null });
    expect(moved.state.stats.effects).toMatchObject({ mine: 1, bomb: 0 });
    expect(moved.events).toContainEqual({ type: 'TILE_EFFECT', effect: 'mine', pieceId: 'red:0', blocked: 'shield' });
  });

  it('mantiene la mina propia y resuelve el efecto fijo al aterrizar el dueño', () => {
    const mines = [{ owner: 'red', tileIndex: 3 }] as const;
    const moved = moveRed({ ...withPieces(0, [0]), mines });
    expect(moved.state.mines).toEqual(mines);
    expect(moved.state.stats.effects).toMatchObject({ mine: 0, bomb: 1 });
  });

  it('bloquea en el siguiente turno base y no agota la trampa en un extra del turno actual', () => {
    const landed = moveRed(withPieces(2, [7])).state;
    expect(landed).toMatchObject({ currentSeat: 0, extraUsed: true });
    expect(landed.players[0]!.pieces[0]!.trapExpiry).toBe(2);
    const extra = accept(landed, roll()).state;
    expect(extra.legalChoices.some(({ pieceId }) => pieceId === 'red:0')).toBe(true);

    const nextTurn = { ...landed, extraUsed: false, rngState: 1, turnCounters: [2, 1, 1, 1] };
    const skipped = accept(nextTurn, roll()).state;
    expect(skipped.currentSeat).toBe(1);
    expect(skipped.players[0]!.pieces[0]!.trapExpiry).toBeNull();
  });

  it('permite usar escudo en zona común e impide usar otro objeto en el extra', () => {
    const stocked = withItem(withPieces(2, [1]), 'SHIELD');
    const used = accept(stocked, { type: 'USE_ITEM', actor: 0, item: 'SHIELD', pieceId: 'red:0' }).state;
    expect(used.players[0]!.pieces[0]!.shieldExpiry).toBe(2);
    expect(used.players[0]!.inventory).toBeNull();
    const extra = withItem({ ...stocked, extraUsed: true }, 'SHIELD');
    expect(applyAction(extra, { type: 'USE_ITEM', actor: 0, item: 'SHIELD', pieceId: 'red:0' }))
      .toEqual({ ok: false, reason: 'illegal-item' });

    const due = { ...used, rngState: 1, turnCounters: [2, 1, 1, 1] };
    const rolled = accept(due, roll()).state;
    const completed = accept(rolled, { type: 'MOVE', actor: 0, pieceId: 'red:0' }).state;
    expect(completed.players[0]!.pieces[0]!.shieldExpiry).toBeNull();
  });

  it('valida una mina vacía no segura a seis pasos como máximo y sustituye la anterior', () => {
    const stocked = {
      ...withItem(withPieces(3, [6, 9]), 'MINE'),
      mines: [{ owner: 'red', tileIndex: 22 }] as const,
    };
    for (const target of [8, 9, 22]) {
      expect(applyAction(stocked, { type: 'USE_ITEM', actor: 0, item: 'MINE', tileIndex: target }))
        .toEqual({ ok: false, reason: 'illegal-item' });
    }
    const used = accept(stocked, { type: 'USE_ITEM', actor: 0, item: 'MINE', tileIndex: 7 }).state;
    expect(used.mines).toEqual([{ owner: 'red', tileIndex: 7 }]);
    expect(used.stats.itemsUsed).toBe(1);
  });

  it('declara victoria inmediatamente con la cuarta ficha y no concede extra por el seis', () => {
    const moved = moveRed(withPieces(2, [69, 'FINISH', 'FINISH', 'FINISH']));
    expect(moved.state).toMatchObject({ phase: 'FINISHED', winner: 'red', stats: { turns: 1 } });
    expect(moved.events.at(-1)).toEqual({ type: 'GAME_WON', color: 'red' });
    expect(moved.events.some(({ type }) => type === 'EXTRA_ROLL')).toBe(false);
    expect(legalActions(moved.state)).toEqual([]);
    expect(applyAction(moved.state, roll())).toEqual({ ok: false, reason: 'wrong-phase' });
  });

  it('resuelve el tiempo agotado sin usar objetos y elige una ficha de menor id', () => {
    const initial = withItem(withPieces(3, [20]), 'SHIELD');
    const timed = accept(initial, { type: 'TIMEOUT', actor: 0 }).state;
    expect(timed.players[0]!.inventory).toBe('SHIELD');
    const moved = accept(timed, { type: 'TIMEOUT', actor: 0 });
    expect(moved.events[0]).toMatchObject({ type: 'PIECE_MOVED', pieceId: 'red:0' });
  });

  it('usa el escudo en la ficha más avanzada con una política reproducible', () => {
    const state = withItem(withPieces(3, [10, 40, 35]), 'SHIELD');
    const action = { type: 'USE_ITEM', actor: 0, item: 'SHIELD', pieceId: 'red:1' };
    expect(chooseBotAction(state)).toEqual(action);
    expect(chooseBotAction({ ...state, rngState: 10 })).toEqual(action);
  });
});
