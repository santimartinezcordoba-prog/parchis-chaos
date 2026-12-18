import { describe, expect, it } from 'vitest';
import {
  BOARD_COLORS,
  COMMON_TILES,
  FINISH,
  ROUTES,
  positionForProgress,
  tileAt,
  type GridPoint,
} from '../../src/core/board';

const coordinate = ({ col, row }: GridPoint) => `${col},${row}`;
const distance = (a: GridPoint, b: GridPoint) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);

describe('anillo común', () => {
  it('numera el perímetro de 18 × 18 de forma única y en sentido horario', () => {
    expect(COMMON_TILES).toHaveLength(68);
    expect(new Set(COMMON_TILES.map(coordinate)).size).toBe(68);
    const boundary = [
      [0, 0, 0], [1, 1, 0], [17, 17, 0], [18, 17, 1], [34, 17, 17],
      [35, 16, 17], [51, 0, 17], [52, 0, 16], [67, 0, 1],
    ] as const;
    for (const [index, col, row] of boundary) {
      expect(tileAt(index)).toMatchObject({ index, col, row });
    }
    COMMON_TILES.forEach((tile, index) => {
      expect(distance(tile, tileAt((index + 1) % 68))).toBe(1);
    });
  });

  it('clasifica las casillas en los cuatro sectores', () => {
    for (const [sector, { start }] of Object.values(ROUTES).entries()) {
      expect([0, 8, 3, 6, 10, 13, 12, 15].map((offset) => tileAt(start + offset).kind))
        .toEqual(['safe', 'safe', 'bomb', 'portal', 'box', 'trap', sector % 2 ? 'steal' : 'swap', sector % 2 ? 'shield' : 'chaos']);
    }
  });

  it('rechaza índices comunes inválidos', () => {
    for (const index of [-1, 68, 0.5, NaN, Infinity]) expect(() => tileAt(index)).toThrow(RangeError);
  });
});

describe('los cuatro recorridos', () => {
  const cases = [
    { color: 'red', start: 0, entry: 67, col: 1, row: 1, colStep: 1, rowStep: 1 },
    { color: 'yellow', start: 17, entry: 16, col: 16, row: 1, colStep: -1, rowStep: 1 },
    { color: 'green', start: 34, entry: 33, col: 16, row: 16, colStep: -1, rowStep: -1 },
    { color: 'blue', start: 51, entry: 50, col: 1, row: 16, colStep: 1, rowStep: -1 },
  ] as const;

  it.each(cases)('$color visita los 68 índices, sus siete nodos privados y la meta', (expected) => {
    const { color, start, entry, col, row, colStep, rowStep } = expected;
    expect(ROUTES[color]).toMatchObject({ start, entry });
    for (let progress = 0; progress < 68; progress += 1) {
      expect(positionForProgress(color, progress)).toBe(tileAt((start + progress) % 68));
    }
    expect(positionForProgress(color, 67)).toBe(tileAt(entry));
    for (let step = 0; step < 7; step += 1) {
      expect(positionForProgress(color, 68 + step)).toEqual({
        zone: 'corridor', color, step, col: col + colStep * step, row: row + rowStep * step,
      });
    }
    expect(distance(tileAt(entry), positionForProgress(color, 68))).toBe(1);
    expect(distance(positionForProgress(color, 74), FINISH)).toBe(3);
    expect(positionForProgress(color, 75)).toBe(FINISH);
  });

  it('reserva una coordenada distinta para cada nodo y comparte solo la meta', () => {
    const positions = [...COMMON_TILES, ...BOARD_COLORS.flatMap((color) => ROUTES[color].corridor), FINISH];
    expect(positions).toHaveLength(97);
    expect(new Set(positions.map(coordinate)).size).toBe(97);
    for (const color of BOARD_COLORS) expect(positionForProgress(color, 75)).toBe(FINISH);
  });

  it('rechaza progresos no enteros o fuera del recorrido', () => {
    for (const progress of [-1, 76, 67.5, NaN, Infinity]) {
      expect(() => positionForProgress('red', progress)).toThrow(RangeError);
    }
  });
});
