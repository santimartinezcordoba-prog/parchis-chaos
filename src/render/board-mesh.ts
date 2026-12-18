import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  ExtrudeGeometry,
  Shape,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  type BufferGeometry,
} from 'three';
import {
  BOARD_COLORS,
  COMMON_TILES,
  FINISH,
  ROUTES,
  type CorridorTile,
  portalDelta,
  tileAt,
  type BoardColor,
  type GridPoint,
} from '../core/board';
import { HOME_FLOOR, HOME_SLOTS, TILE_HEIGHT, homeLayout } from './board-layout';
import { makeDeckTexture, makeEmblem, makeTilePrint, worldPoint } from './board-print';
import { COLOR_THEME, TILE_THEME } from './board-theme';

const TILE_WIDTH = 0.96;
const DECK_WIDTH = 19.3;

const palette = {
  base: '#332945',
  edge: '#594376',
  trim: '#9174b2',
  dark: '#20192e',
  cream: '#fff2c4',
  gold: '#edb752',
};

function material(color: string) {
  return new MeshStandardMaterial({ color, roughness: 0.66 });
}

function block(
  parent: Group,
  dimensions: [number, number, number],
  position: [number, number, number],
  paint: MeshStandardMaterial,
) {
  const mesh = new Mesh(new BoxGeometry(...dimensions), paint);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function platform(board: Group, paints: Record<keyof typeof palette, MeshStandardMaterial>) {
  block(board, [DECK_WIDTH - 0.75, 0.71, DECK_WIDTH - 0.75], [0, -0.95, 0], paints.dark);
  block(board, [DECK_WIDTH, 0.67, DECK_WIDTH], [0, -0.34, 0], paints.edge);
  block(board, [DECK_WIDTH + 0.12, 0.10, DECK_WIDTH + 0.12], [0, -0.43, 0], paints.trim);

  const map = makeDeckTexture();
  const surface = new Mesh(new PlaneGeometry(DECK_WIDTH, DECK_WIDTH), new MeshStandardMaterial({ map }));
  surface.rotation.x = -Math.PI / 2;
  surface.receiveShadow = true;
  board.add(surface);
}

function makeWalkways(connections: readonly { from: GridPoint; to: GridPoint; color: string }[]) {
  const mesh = new InstancedMesh(new BoxGeometry(0.25, 0.08, 1), material('#ffffff'), connections.length);
  const transform = new Object3D();
  const paint = new Color();

  connections.forEach(({ from, to, color }, index) => {
    const a = worldPoint(from);
    const b = worldPoint(to);
    const deltaX = b.x - a.x;
    const deltaZ = b.z - a.z;

    transform.position.set((a.x + b.x) / 2, 0.06, (a.z + b.z) / 2);
    transform.rotation.y = Math.atan2(deltaX, deltaZ);
    transform.scale.z = Math.hypot(deltaX, deltaZ);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    mesh.setColorAt(index, paint.set(color));
  });

  mesh.receiveShadow = true;
  return mesh;
}

function makeHouse(
  color: BoardColor,
  paints: Record<keyof typeof palette, MeshStandardMaterial>,
  trim: MeshStandardMaterial,
) {
  const theme = COLOR_THEME[color];
  const layout = homeLayout(color);
  const house = new Group();
  house.position.set(layout.x, 0, layout.z);

  block(house, [3.74, 0.85, 3.74], [0, -0.44, 0], paints.base);
  block(house, [3.66, 0.15, 3.66], [0, -0.12, 0], trim);
  block(house, [3.3, 0.23, 3.3], [0, 0.08, 0], paints.edge);
  const courtyard = new Group();
  courtyard.rotation.y = layout.angle;
  house.add(courtyard);

  const socketGeometry = new CylinderGeometry(0.35, 0.35, 0.06, 10);
  for (const slot of HOME_SLOTS) {
    const socket = new Mesh(socketGeometry, paints.trim);
    socket.position.set(slot.x, HOME_FLOOR - 0.03, slot.z);
    socket.receiveShadow = true;
    courtyard.add(socket);
  }

  const pavilion = new Group();
  pavilion.position.z = -0.73;
  pavilion.scale.setScalar(0.69);
  courtyard.add(pavilion);

  const paint = material(theme.color);
  block(pavilion, [2.02, 0.96, 1.79], [0, 0.76, 0], trim);
  block(pavilion, [0.96, 0.68, 0.10], [0, 0.66, 0.92], paints.dark);
  block(pavilion, [0.76, 0.54, 0.06], [0, 0.59, 0.985], paint);
  block(pavilion, [0.13, 0.45, 0.10], [-0.73, 0.79, 0.94], paints.cream);
  block(pavilion, [0.13, 0.45, 0.10], [0.73, 0.79, 0.94], paints.cream);
  block(pavilion, [2.31, 0.14, 2.31], [0, 1.26, 0], paints.cream);

  const roof = new Mesh(new CylinderGeometry(0.7, 1.72, 0.68, 4), paint);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 1.65;
  roof.castShadow = true;
  roof.receiveShadow = true;
  pavilion.add(roof);

  const emblem = new Mesh(new PlaneGeometry(0.86, 0.86),
    new MeshStandardMaterial({ map: makeEmblem(theme.symbol, theme.rail, '#fff1cb') }));
  emblem.rotation.x = -Math.PI / 2;
  emblem.position.y = 1.994;
  pavilion.add(emblem);

  return house;
}

function goal(board: Group, paints: Record<keyof typeof palette, MeshStandardMaterial>) {
  const rim = new Mesh(new CylinderGeometry(1.38, 1.33, 0.19, 8), paints.dark);
  rim.rotation.y = Math.PI / 8;
  rim.position.y = 0.1;
  rim.castShadow = true;
  rim.receiveShadow = true;
  board.add(rim);

  const podium = new Mesh(new CylinderGeometry(1.27, 1.34, 0.22, 8), paints.gold);
  podium.position.y = 0.26;
  podium.rotation.y = Math.PI / 8;
  podium.castShadow = true;
  podium.receiveShadow = true;
  board.add(podium);

  const emblem = new Mesh(new PlaneGeometry(1.43, 1.43),
    new MeshStandardMaterial({ map: makeEmblem('goal', '#edb752', '#3a2436') }));
  emblem.rotation.x = -Math.PI / 2;
  emblem.position.y = 0.372;
  board.add(emblem);
  return podium;
}

function makeTileBodies(
  tiles: readonly { point: GridPoint; color: string }[],
  geometry: BufferGeometry,
  paint: MeshStandardMaterial,
) {
  const mesh = new InstancedMesh(geometry, paint, tiles.length);
  const transform = new Object3D();
  const color = new Color();
  tiles.forEach((tile, index) => {
    const { x, z } = worldPoint(tile.point);
    transform.position.set(x, TILE_HEIGHT / 2, z);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    mesh.setColorAt(index, color.set(tile.color).multiplyScalar(0.62));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function addPortalSigns(board: Group) {
  const shape = new Shape();
  shape.moveTo(-0.49, -0.10);
  shape.lineTo(0.03, -0.10);
  shape.lineTo(0.03, -0.32);
  shape.lineTo(0.52, 0);
  shape.lineTo(0.03, 0.32);
  shape.lineTo(0.03, 0.10);
  shape.lineTo(-0.49, 0.10);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  const portals = COMMON_TILES.filter(({ kind }) => kind === 'portal');
  const signs = new InstancedMesh(geometry, material('#ffffff'), portals.length);
  board.add(signs);
  let previous: number | undefined;
  function setDirection(direction: 1 | -1) {
    if (previous === direction) return;
    previous = direction;
    const transform = new Object3D();
    portals.forEach((point, index) => {
      const { x, z } = worldPoint(point);
      const forward = portalDelta(point.sector, direction) > 0;
      const angle = BOARD_COLORS.indexOf(point.sector) * Math.PI / 2;
      transform.position.set(x - Math.sin(angle), 0.04, z + Math.cos(angle));
      transform.rotation.y = -angle + (forward ? 0 : Math.PI);
      transform.updateMatrix();
      signs.setMatrixAt(index, transform.matrix);
      signs.setColorAt(index, new Color(forward ? '#72fcea' : '#ff86c0'));
    });
    signs.instanceMatrix.needsUpdate = true;
    signs.instanceColor!.needsUpdate = true;
  }
  setDirection(1);
  return setDirection;
}

export function createBoardMesh() {
  const board = new Group();
  const paints = {
    base: material(palette.base),
    edge: material(palette.edge),
    trim: material(palette.trim),
    dark: material(palette.dark),
    cream: material(palette.cream),
    gold: material(palette.gold),
  };
  platform(board, paints);

  const commonPrints = COMMON_TILES.map((tile) => {
    const theme = COLOR_THEME[tile.sector];
    const start = tile.index === ROUTES[tile.sector].start;
    if (start) return { point: tile, color: theme.color, number: tile.index, icon: theme.symbol };

    const style = tile.kind === 'normal' ? undefined : TILE_THEME[tile.kind];
    return { point: tile, color: style?.color ?? theme.track, number: tile.index, icon: style?.icon };
  });

  const houses = new Group();
  const connections: { from: GridPoint; to: GridPoint; color: string }[] = [];
  board.add(houses);
  const corridorPrints = BOARD_COLORS.flatMap((color) => {
    const theme = COLOR_THEME[color];
    const route = ROUTES[color];
    const rail = material(theme.rail);
    const points = [tileAt(route.entry), ...route.corridor, FINISH];
    for (let index = 1; index < points.length; index += 1) {
      connections.push({ from: points[index - 1]!, to: points[index]!, color: theme.rail });
    }
    houses.add(makeHouse(color, paints, rail));
    return route.corridor.map((point) => ({ point, color: theme.color, icon: theme.symbol }));
  });

  const tileGeometry = new BoxGeometry(TILE_WIDTH, TILE_HEIGHT, TILE_WIDTH);
  const tilePaint = material('#ffffff');
  const common = makeTileBodies(commonPrints, tileGeometry, tilePaint);
  const corridors = makeTileBodies(corridorPrints, tileGeometry, tilePaint);
  board.add(makeWalkways(connections), common, corridors, makeTilePrint([...commonPrints, ...corridorPrints], TILE_WIDTH, TILE_HEIGHT + 0.002));
  const goalSurface = goal(board, paints);
  const setPortalDirection = addPortalSigns(board);

  let objects = 0;
  board.traverse((object) => {
    if (object instanceof Mesh) objects += 1;
  });

  return {
    board,
    setPortalDirection,
    pickSurfaces: { common, corridors, goal: goalSurface },
    corridorTiles: corridorPrints.map(({ point }): CorridorTile => point),
    commonCount: common.count,
    corridorCount: corridors.count,
    homeCount: houses.children.length,
    objects,
  };
}

export function disposeBoard(board: Group) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<MeshStandardMaterial>();
  board.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    if (object instanceof InstancedMesh) object.dispose();
    geometries.add(object.geometry);
    materials.add(object.material as MeshStandardMaterial);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const paint of materials) {
    paint.map?.dispose();
    paint.dispose();
  }
}
