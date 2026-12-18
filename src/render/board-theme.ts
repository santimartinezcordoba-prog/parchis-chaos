import type { BoardColor, TileKind } from '../core/board';

export const COLOR_THEME = {
  red: { name: 'Rojo', symbol: 'circle', color: '#ff5966', rail: '#9e314a', track: '#dbc0ce' },
  yellow: { name: 'Amarillo', symbol: 'star', color: '#ffcb49', rail: '#9d5923', track: '#e2c9a1' },
  green: { name: 'Verde', symbol: 'triangle', color: '#60dfa3', rail: '#227c64', track: '#adcfc7' },
  blue: { name: 'Azul', symbol: 'diamond', color: '#54bfff', rail: '#2c559c', track: '#b3c5e0' },
} as const satisfies Record<BoardColor, { name: string; symbol: string; color: string; rail: string; track: string }>;

export const TILE_THEME = {
  safe: { label: 'Seguro', icon: 'safe', color: '#b9a2ff' },
  bomb: { label: 'Bomba', icon: 'bomb', color: '#ffa6a3' },
  portal: { label: 'Portal', icon: 'portal', color: '#87deef' },
  box: { label: 'Caja', icon: 'box', color: '#ffd574' },
  swap: { label: 'Intercambio', icon: 'swap', color: '#67e2ce' },
  steal: { label: 'Robo', icon: 'steal', color: '#ffac72' },
  chaos: { label: 'Caos', icon: 'chaos', color: '#ff8bce' },
  shield: { label: 'Escudo', icon: 'shield', color: '#a5caff' },
  trap: { label: 'Trampa', icon: 'trap', color: '#a5dc95' },
} as const satisfies Record<Exclude<TileKind, 'normal'>, { label: string; icon: string; color: string }>;

export const ICONS = {
  circle: ['01110', '11111', '11111', '11111', '01110'],
  star: ['00100', '00100', '11111', '01110', '01010'],
  triangle: ['00100', '00100', '01110', '01110', '11111'],
  diamond: ['00100', '01110', '11111', '01110', '00100'],
  safe: ['11111', '11011', '10001', '01110', '00100'],
  bomb: ['00001', '00110', '01110', '11111', '01110'],
  portal: ['01110', '11011', '10101', '11011', '01110'],
  box: ['11111', '10001', '10101', '10001', '11111'],
  trap: ['00100', '01110', '11011', '11011', '11111'],
  swap: ['00010', '11111', '01010', '11111', '01000'],
  steal: ['01010', '11111', '10101', '11111', '01010'],
  chaos: ['00111', '01110', '11111', '01100', '11000'],
  shield: ['11111', '10101', '11011', '01110', '00100'],
  goal: ['10001', '01010', '11111', '01110', '11011'],
} as const;

export type Icon = keyof typeof ICONS;
