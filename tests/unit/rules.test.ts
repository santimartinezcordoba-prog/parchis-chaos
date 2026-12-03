import { describe, expect, it } from 'vitest';
import { BOARD_COLORS } from '../../src/core/board';
import { rollDie } from '../../src/core/rng';
import { applyAction, createGame, legalActions } from '../../src/core/rules';
import type { Action, GameState, Progress } from '../../src/core/types';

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
    expect(result.events).toEqual([{ type: 'PIECE_MOVED', pieceId: 'red:2', from: 'HOME', path: [0] }]);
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
    for (let seat = 0; seat < 4; seat += 1) {
      const result = accept(state, roll(seat));
      state = result.state;
      const event = result.events[0]!;
      if (event.type === 'DICE_ROLLED') dice.push(event.value);
      expect(state.phase).toBe('PRE_ROLL');
      expect(state.legalChoices).toEqual([]);
    }
    expect(dice).toEqual([2, 4, 6, 6]);
    expect(state).toMatchObject({ currentSeat: 0, round: 2, revision: 4 });
  });

  it('excluye destinos ocupados al comparar coordenadas comunes y privadas por separado', () => {
    const common = accept(withPieces(1, [0], [53]), roll());
    expect(common.state.legalChoices).toEqual([]);
    const corridor = accept(withPieces(2, [68, 74]), roll());
    expect(corridor.state.legalChoices).toEqual([]);
    const start = accept(withPieces(3, [0]), roll());
    expect(start.state.legalChoices).toEqual([{ pieceId: 'red:0', to: 5 }]);
  });

  it('publica cada nodo atravesado al pasar del anillo al corredor', () => {
    const rolled = accept(withPieces(3, [65]), roll());
    const moved = accept(rolled.state, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
    expect(moved.events).toEqual([{ type: 'PIECE_MOVED', pieceId: 'red:0', from: 65, path: [66, 67, 68, 69, 70] }]);
    expect(moved.state.players[0]!.pieces[0]!.progress).toBe(70);
  });

  it('llega a meta con el número exacto y no vuelve a ofrecer una ficha terminada', () => {
    const rolled = accept(withPieces(3, [70, 'FINISH']), roll());
    expect(rolled.state.legalChoices).toContainEqual({ pieceId: 'red:0', to: 'FINISH' });
    expect(rolled.state.legalChoices.some(({ pieceId }) => pieceId === 'red:1')).toBe(false);
    const moved = accept(rolled.state, { type: 'MOVE', actor: 0, pieceId: 'red:0' });
    expect(moved.events).toEqual([{
      type: 'PIECE_MOVED', pieceId: 'red:0', from: 70, path: [71, 72, 73, 74, 'FINISH'],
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
