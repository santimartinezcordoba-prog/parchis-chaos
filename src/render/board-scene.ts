import {
  AmbientLight,
  Box3,
  DirectionalLight,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PCFShadowMap,
  Raycaster,
  RingGeometry,
  Scene,
  Vector2,
  WebGLRenderer,
} from 'three';
import { COMMON_TILES, FINISH, tileAt, type BoardPosition } from '../core/board';
import type { GameState, Mine, PieceId, Player } from '../core/types';
import { createBoardCamera } from './board-camera';
import { GOAL_HEIGHT, TILE_HEIGHT } from './board-layout';
import { createBoardMesh, disposeBoard } from './board-mesh';
import { makeEmblem, worldPoint } from './board-print';
import { createDicePhysics } from './dice-physics';
import { createPieceMeshes } from './piece-mesh';

export type BoardHit =
  | { kind: 'piece'; id: PieceId }
  | { kind: 'destination'; point: BoardPosition }
  | { kind: 'dice' };

export function createBoardScene(canvas: HTMLCanvasElement, players: readonly Player[]) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  const mesh = createBoardMesh();
  const pawns = createPieceMeshes(players);
  const dice = createDicePhysics();
  const bounds = new Box3().setFromObject(mesh.board).expandByObject(pawns.group);
  const cameraRig = createBoardCamera(canvas, bounds);
  const raycaster = new Raycaster();
  const pointer = new Vector2();

  const markerGeometry = new RingGeometry(0.52, 0.65, 4, 1, Math.PI / 4);
  const readyMarker = new MeshBasicMaterial({ color: '#b0f4e0', transparent: true, opacity: 0.8 });
  const selectedMarker = new MeshBasicMaterial({ color: '#ffdc63' });
  const markers = Array.from({ length: 24 }, () => {
    const marker = new Mesh(markerGeometry, readyMarker);
    marker.rotation.x = -Math.PI / 2;
    marker.visible = false;
    return marker;
  });
  const mineGeometry = new CylinderGeometry(0.27, 0.3, 0.13, 8);
  const mineBadge = new PlaneGeometry(0.34, 0.34);
  const minePaint = new MeshStandardMaterial({ color: '#592b43', roughness: 0.65 });
  const mineSign = new MeshStandardMaterial({ map: makeEmblem('bomb', '#592b43', '#ffbc8f') });
  const mineMarkers = Array.from({ length: players.length + 3 }, () => {
    const group = new Group();
    const base = new Mesh(mineGeometry, minePaint);
    const sign = new Mesh(mineBadge, mineSign);
    sign.rotation.x = -Math.PI / 2;
    sign.position.y = 0.066;
    group.add(base, sign);
    group.visible = false;
    return group;
  });

  function showMines(mines: readonly Mine[]) {
    mineMarkers.forEach((marker, index) => {
      const mine = mines[index];
      marker.visible = mine !== undefined;
      if (mine) {
        const { x, z } = worldPoint(tileAt(mine.tileIndex));
        marker.position.set(x, TILE_HEIGHT + 0.065, z);
      }
    });
  }

  const { pickSurfaces } = mesh;
  const pickables = [...pawns.bodies, ...Object.values(pickSurfaces), dice.mesh];

  const ambient = new AmbientLight(0xdacbff, 1.55);
  const sun = new DirectionalLight(0xffefd4, 2.45);
  sun.position.set(-11, 24, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 58;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  scene.add(ambient, sun, mesh.board, pawns.group, dice.tray, ...markers, ...mineMarkers);

  return {
    resize(width: number, height: number, pixelRatio: number): void {
      if (width <= 0 || height <= 0) return;
      cameraRig.resize(width, height);
      renderer.setPixelRatio(Math.min(pixelRatio, 2));
      renderer.setSize(width, height, false);
    },
    draw(atMs: number): void {
      const moving = pawns.update(atMs);
      if (dice.update(atMs) || moving) renderer.shadowMap.needsUpdate = true;
      cameraRig.update();
      renderer.render(scene, cameraRig.camera);
    },
    setTopDown: cameraRig.setTopDown,
    recenter: cameraRig.recenter,
    startRoll: dice.start,
    showDiceFace: dice.showFace,
    animateMoves: pawns.animate,
    settle(state: GameState, atMs: number) {
      dice.update(atMs);
      dice.settle();
      pawns.settle(state.players);
      showMines(state.mines);
      mesh.setPortalDirection(state.portalDirection);
      renderer.shadowMap.needsUpdate = true;
    },
    reset(state: GameState) {
      dice.reset();
      pawns.settle(state.players);
      showMines(state.mines);
      mesh.setPortalDirection(state.portalDirection);
      renderer.shadowMap.needsUpdate = true;
    },
    showChoices(choices: readonly PieceId[], selected: PieceId | null, destinations: ReadonlyMap<BoardPosition, boolean>) {
      pawns.showChoices(choices, selected);
      markers.forEach((marker) => { marker.visible = false; });
      let index = 0;
      for (const [point, isSelected] of destinations) {
        const marker = markers[index++]!;
        const { x, z } = worldPoint(point);
        const height = point.zone === 'finish' ? GOAL_HEIGHT : TILE_HEIGHT;
        marker.position.set(x, height + 0.016, z);
        marker.material = isSelected ? selectedMarker : readyMarker;
        marker.visible = true;
      }
    },
    pick(clientX: number, clientY: number): BoardHit | undefined {
      const bounds = canvas.getBoundingClientRect();
      pointer.set(
        2 * (clientX - bounds.left) / bounds.width - 1,
        1 - 2 * (clientY - bounds.top) / bounds.height,
      );
      cameraRig.camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer, cameraRig.camera);
      const hit = raycaster.intersectObjects(pickables, false).find(({ object }) => object.parent?.visible !== false);
      if (!hit) return undefined;
      if (hit.object === dice.mesh) return { kind: 'dice' };
      if (hit.object === pickSurfaces.goal) return { kind: 'destination', point: FINISH };

      if (hit.instanceId !== undefined) {
        const tiles = hit.object === pickSurfaces.common ? COMMON_TILES : mesh.corridorTiles;
        const point = tiles[hit.instanceId];
        if (point) return { kind: 'destination', point };
      }

      if (hit.object instanceof Mesh) {
        const id = pawns.pieceIdFor(hit.object);
        if (id) return { kind: 'piece', id };
      }
      return undefined;
    },
    snapshot() {
      const { calls, triangles } = renderer.info.render;
      return {
        calls,
        triangles,
        objects: mesh.objects + pawns.visibleObjects() + dice.tray.children.length
          + markers.filter(({ visible }) => visible).length + mineMarkers.filter(({ visible }) => visible).length * 2,
        board: { common: mesh.commonCount, corridors: mesh.corridorCount, homes: mesh.homeCount },
        camera: cameraRig.snapshot(),
        viewport: { width: canvas.width, height: canvas.height },
      };
    },
    inspection() {
      return { ...pawns.snapshot(), ...dice.snapshot() };
    },
    dispose(): void {
      cameraRig.dispose();
      disposeBoard(mesh.board);
      pawns.dispose();
      dice.dispose();
      mineGeometry.dispose();
      mineBadge.dispose();
      minePaint.dispose();
      mineSign.map?.dispose();
      mineSign.dispose();
      markerGeometry.dispose();
      readyMarker.dispose();
      selectedMarker.dispose();
      sun.dispose();
      renderer.dispose();
    },
  };
}

export type BoardScene = ReturnType<typeof createBoardScene>;
