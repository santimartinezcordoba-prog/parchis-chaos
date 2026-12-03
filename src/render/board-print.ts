import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  NearestMipmapNearestFilter,
  SRGBColorSpace,
} from 'three';
import { FINISH, type GridPoint } from '../core/board';
import { ICONS, type Icon } from './board-theme';

type TilePrint = Readonly<{
  point: GridPoint;
  color: string;
  number?: number;
  icon?: Icon;
}>;

const DIGITS = [
  ['111', '101', '101', '101', '111'],
  ['010', '110', '010', '010', '111'],
  ['111', '001', '111', '100', '111'],
  ['111', '001', '111', '001', '111'],
  ['101', '101', '111', '001', '001'],
  ['111', '100', '111', '001', '111'],
  ['111', '100', '111', '101', '111'],
  ['111', '001', '010', '010', '010'],
  ['111', '101', '111', '101', '111'],
  ['111', '101', '111', '001', '111'],
] as const;

export function worldPoint(point: GridPoint) {
  return { x: point.col - FINISH.col, z: point.row - FINISH.row };
}

function pixels(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo crear la textura del tablero.');
  return context;
}

function textureFrom({ canvas }: CanvasRenderingContext2D) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestMipmapNearestFilter;
  return texture;
}

function stamp(
  context: CanvasRenderingContext2D,
  rows: readonly string[],
  x: number,
  y: number,
  scale: number,
): void {
  rows.forEach((row, rowIndex) => {
    Array.from(row).forEach((pixel, colIndex) => {
      if (pixel === '1') context.fillRect(x + colIndex * scale, y + rowIndex * scale, scale, scale);
    });
  });
}

function printTile(context: CanvasRenderingContext2D, tile: TilePrint) {
  context.fillStyle = tile.color;
  context.fillRect(0, 0, 32, 32);
  context.fillStyle = '#21162938';
  context.fillRect(0, 29, 32, 3);
  context.fillRect(29, 2, 3, 27);
  context.fillStyle = '#ffffff6b';
  context.fillRect(0, 0, 32, 2);
  context.fillRect(0, 2, 2, 27);

  context.fillStyle = '#2c1f3a';
  if (tile.icon) {
    const numbered = tile.number !== undefined;
    stamp(context, ICONS[tile.icon], numbered ? 8 : 6, numbered ? 3 : 6, numbered ? 3 : 4);
  }

  if (tile.number !== undefined) {
    const digits = String(tile.number).padStart(2, '0');
    Array.from(digits).forEach((digit, index) => {
      stamp(context, DIGITS[Number(digit)]!, 9 + 8 * index, tile.icon ? 19 : 11, 2);
    });
  }
}

export function makeTilePrint(tiles: readonly TilePrint[], edge: number, height: number) {
  const columns = 12;
  const cell = 32;
  const context = pixels(columns * cell, Math.ceil(tiles.length / columns) * cell);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const d = edge / 2;

  tiles.forEach((tile, index) => {
    const i = index % columns * cell;
    const j = Math.floor(index / columns) * cell;
    context.save();
    context.translate(i, j);
    printTile(context, tile);
    context.restore();

    const { x, z } = worldPoint(tile.point);
    positions.push(x - d, height, z - d, x + d, height, z - d,
      x + d, height, z + d, x - d, height, z + d);

    const left = (i + 0.5) / context.canvas.width;
    const right = (i + cell - 0.5) / context.canvas.width;
    const top = 1 - (j + 0.5) / context.canvas.height;
    const bottom = 1 - (j + cell - 0.5) / context.canvas.height;
    uvs.push(left, top, right, top, right, bottom, left, bottom);
    const vertex = index * 4;
    indices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2);
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const map = textureFrom(context);
  const print = new Mesh(geometry, new MeshStandardMaterial({ map, roughness: 0.82 }));
  print.receiveShadow = true;
  return print;
}

function iconContext(icon: Icon, background: string, foreground: string) {
  const context = pixels(32, 32);
  context.fillStyle = background;
  context.fillRect(0, 0, 32, 32);
  context.fillStyle = foreground;
  stamp(context, ICONS[icon], 6, 6, 4);
  return context;
}

export function makeIconCanvas(icon: Icon, background: string, foreground: string) {
  const { canvas } = iconContext(icon, background, foreground);
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

export function makeEmblem(icon: Icon, background: string, foreground: string) {
  return textureFrom(iconContext(icon, background, foreground));
}

export function makeDeckTexture() {
  const context = pixels(80, 80);
  context.fillStyle = '#393050';
  context.fillRect(0, 0, 80, 80);

  for (let row = 0; row < 20; row += 1) {
    for (let col = 0; col < 20; col += 1) {
      context.fillStyle = (row + col) % 2 === 0 ? '#3d3458' : '#37304e';
      context.fillRect(col * 4 + 1, row * 4 + 1, 3, 3);
    }
  }

  return textureFrom(context);
}
