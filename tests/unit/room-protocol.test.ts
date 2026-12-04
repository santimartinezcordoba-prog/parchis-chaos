import { describe, expect, it } from 'vitest';
import { createGame } from '../../src/core/rules';
import { asCoreAction, intentFor } from '../../src/net/protocol';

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
  });
});
