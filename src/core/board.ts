export const BOARD_SIZE = 18;
export const SECTOR_LENGTH = BOARD_SIZE - 1;
export const COMMON_LENGTH = 4 * SECTOR_LENGTH;
export const CORRIDOR_LENGTH = 7;
export const FINISH_PROGRESS = COMMON_LENGTH + CORRIDOR_LENGTH;

export const BOARD_COLORS = ['red', 'yellow', 'green', 'blue'] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];
export type TileKind = 'normal' | 'safe' | 'bomb' | 'portal' | 'box' | 'trap' | 'swap' | 'steal' | 'chaos' | 'shield';

export type GridPoint = Readonly<{ col: number; row: number }>;

export type CommonTile = GridPoint & Readonly<{
  zone: 'common';
  index: number;
  sector: BoardColor;
  kind: TileKind;
}>;

export type CorridorTile = GridPoint & Readonly<{
  zone: 'corridor';
  color: BoardColor;
  step: number;
}>;

export const FINISH = { zone: 'finish', col: SECTOR_LENGTH / 2, row: SECTOR_LENGTH / 2 } as const;

const SPECIAL_OFFSETS: Readonly<Partial<Record<number, TileKind>>> = {
  0: 'safe',
  3: 'bomb',
  6: 'portal',
  8: 'safe',
  10: 'box',
  13: 'trap',
};

function perimeterPoint(sector: number, offset: number): GridPoint {
  switch (sector) {
    case 0: return { col: offset, row: 0 };
    case 1: return { col: SECTOR_LENGTH, row: offset };
    case 2: return { col: SECTOR_LENGTH - offset, row: SECTOR_LENGTH };
    default: return { col: 0, row: SECTOR_LENGTH - offset };
  }
}

export const COMMON_TILES: readonly CommonTile[] = Array.from({ length: COMMON_LENGTH }, (_, index) => {
  const sector = Math.floor(index / SECTOR_LENGTH);
  const offset = index % SECTOR_LENGTH;
  return {
    ...perimeterPoint(sector, offset),
    zone: 'common',
    index,
    sector: BOARD_COLORS[sector]!,
    kind: offset === 12 ? (sector % 2 === 0 ? 'swap' : 'steal')
      : offset === 15 ? (sector % 2 === 0 ? 'chaos' : 'shield')
      : SPECIAL_OFFSETS[offset] ?? 'normal',
  };
});

function makeRoute(color: BoardColor, sector: number) {
  const start = sector * SECTOR_LENGTH;
  const entry = (start + COMMON_LENGTH - 1) % COMMON_LENGTH;
  const corner = COMMON_TILES[start]!;
  const colDirection = Math.sign(FINISH.col - corner.col);
  const rowDirection = Math.sign(FINISH.row - corner.row);

  const corridor: readonly CorridorTile[] = Array.from({ length: CORRIDOR_LENGTH }, (_, step) => ({
    zone: 'corridor',
    color,
    step,
    col: corner.col + (step + 1) * colDirection,
    row: corner.row + (step + 1) * rowDirection,
  }));

  return { start, entry, corridor } as const;
}

export const ROUTES = {
  red: makeRoute('red', 0),
  yellow: makeRoute('yellow', 1),
  green: makeRoute('green', 2),
  blue: makeRoute('blue', 3),
} as const;

export function tileAt(index: number): CommonTile {
  if (!Number.isInteger(index) || index < 0 || index >= COMMON_LENGTH) {
    throw new RangeError('El índice común debe estar entre 0 y 67.');
  }
  return COMMON_TILES[index]!;
}

export type BoardPosition = CommonTile | CorridorTile | typeof FINISH;

export function positionForProgress(color: BoardColor, progress: number): BoardPosition {
  if (!Number.isInteger(progress) || progress < 0 || progress > FINISH_PROGRESS) {
    throw new RangeError('El progreso debe estar entre 0 y 75.');
  }

  const route = ROUTES[color];
  if (progress < COMMON_LENGTH) return tileAt((route.start + progress) % COMMON_LENGTH);
  if (progress === FINISH_PROGRESS) return FINISH;
  return route.corridor[progress - COMMON_LENGTH]!;
}

export function commonProgress(color: BoardColor, index: number): number {
  return (index - ROUTES[color].start + COMMON_LENGTH) % COMMON_LENGTH;
}

export function portalDelta(sector: BoardColor, direction: 1 | -1): number {
  return (sector === 'red' || sector === 'green' ? 4 : -4) * direction;
}
