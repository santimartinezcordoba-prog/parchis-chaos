import { describe, expect, it } from 'vitest';
import { createGame } from '../../src/core/rules';
import { asCoreAction, createRoomGame, intentFor, lobbyPlayerCount } from '../../src/net/protocol';

describe('plazas y mensajes de sala', () => {
  it.each([
    { capacity: 2, colors: ['red', 'green'] },
    { capacity: 3, colors: ['red', 'yellow', 'green'] },
    { capacity: 4, colors: ['red', 'yellow', 'green', 'blue'] },
  ] as const)('asigna los colores de $capacity plazas en el orden de entrada', ({ capacity, colors }) => {
    const state = createGame(22, 'humans', capacity);
    expect(state.players.map(({ color }) => color)).toEqual(colors);
    expect(state.players.every(({ kind, pieces }) => kind === 'human' && pieces.length === 4)).toBe(true);
    expect(state.turnCounters).toHaveLength(capacity);
  });

  it('envía solo la intención y reconstruye el actor de la plaza autenticada', () => {
    const message = intentFor({ type: 'MOVE', actor: 2, pieceId: 'green:0' });
    expect(message).toEqual({ type: 'MOVE', pieceId: 'green:0' });
    expect(asCoreAction(message!, 1)).toEqual({ type: 'MOVE', pieceId: 'green:0', actor: 1 });
    expect(intentFor({ type: 'TIMEOUT', actor: 1 })).toBeUndefined();
    for (const action of [
      { type: 'USE_ITEM', actor: 1, item: 'SHIELD', pieceId: 'green:3' },
      { type: 'USE_ITEM', actor: 1, item: 'MINE', tileIndex: 24 },
    ] as const) {
      const intent = intentFor(action)!;
      expect(intent).not.toHaveProperty('actor');
      expect(asCoreAction(intent, 1)).toEqual(action);
    }
  });
});

describe('vestíbulo', () => {
  const members = [0, 1, 2, 3].map((seat) => ({ uid: String(seat), seat, ready: true, connected: true }));

  it('admite de dos a cuatro personas listas sin obligar a llenar todas las plazas', () => {
    expect(lobbyPlayerCount([])).toBeUndefined();
    expect(lobbyPlayerCount(members.slice(0, 1))).toBeUndefined();
    for (const size of [2, 3, 4]) expect(lobbyPlayerCount(members.slice(0, size))).toBe(size);
  });

  it('reserva las últimas plazas para bots sin crear jugadores anónimos adicionales', () => {
    expect(lobbyPlayerCount([], 2)).toBeUndefined();
    expect(lobbyPlayerCount(members.slice(0, 1), 1)).toBe(2);
    expect(lobbyPlayerCount(members.slice(0, 2), 3)).toBeUndefined();
    const room = createRoomGame(23, 4, 2);
    expect(room.players.map(({ kind }) => kind)).toEqual(['human', 'human', 'bot', 'bot']);
  });

  it('impide iniciar con una persona desconectada aunque tuviera el listo marcado', () => {
    expect(lobbyPlayerCount([{ ...members[0]!, connected: false }], 1)).toBeUndefined();
  });

  it('no permite empezar si alguna persona no está lista', () => {
    expect(lobbyPlayerCount([members[0]!, { ...members[1]!, ready: false }])).toBeUndefined();
  });
});
