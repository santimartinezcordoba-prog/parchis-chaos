import {
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  Vector2,
  Vector3,
} from 'three';
import { BOARD_COLORS, FINISH_PROGRESS, positionForProgress, type BoardPosition } from '../core/board';
import type { MoveChoice, Piece, PieceId, PieceMoved, Player, Progress } from '../core/types';
import { GOAL_HEIGHT, HOME_FLOOR, HOME_SLOTS, TILE_HEIGHT, homeLayout } from './board-layout';
import { makeEmblem, worldPoint } from './board-print';
import { COLOR_THEME } from './board-theme';

const STEP_MS = 165;
const UP = new Vector3(0, 1, 0);

export function pointForProgress(piece: Piece, progress: Progress): BoardPosition | undefined {
  if (progress === 'HOME') return undefined;
  return positionForProgress(piece.owner, progress === 'FINISH' ? FINISH_PROGRESS : progress);
}

function poseFor(piece: Piece, progress: Progress) {
  const point = pointForProgress(piece, progress);
  if (!point) {
    const layout = homeLayout(piece.owner);
    const slot = HOME_SLOTS[piece.slot];
    const position = new Vector3(slot.x, HOME_FLOOR, slot.z).applyAxisAngle(UP, layout.angle);
    position.x += layout.x;
    position.z += layout.z;
    return { position, scale: 1 };
  }

  if (point.zone === 'finish') {
    const layout = homeLayout(piece.owner);
    const col = (layout.x > 0 ? 2 : 0) + piece.slot % 2;
    const row = (layout.z > 0 ? 2 : 0) + Math.floor(piece.slot / 2);
    return { position: new Vector3((col - 1.5) * 0.42, GOAL_HEIGHT, (row - 1.5) * 0.42), scale: 0.63 };
  }

  const { x, z } = worldPoint(point);
  return { position: new Vector3(x, TILE_HEIGHT, z), scale: 1 };
}

type Pose = ReturnType<typeof poseFor>;

export function createPieceMeshes(players: readonly Player[]) {
  const group = new Group();
  const profile = [
    [0, 0], [0.28, 0], [0.31, 0.055], [0.31, 0.13], [0.24, 0.18],
    [0.18, 0.21], [0.13, 0.42], [0.20, 0.49], [0.23, 0.58],
    [0.23, 0.69], [0.16, 0.80], [0, 0.80],
  ] as const;
  const bodyGeometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 12);
  const emblemGeometry = new PlaneGeometry(0.25, 0.25);
  const outlineGeometry = new RingGeometry(0.32, 0.38, 20);
  const readyMaterial = new MeshBasicMaterial({ color: '#b0f4e0' });
  const selectedMaterial = new MeshBasicMaterial({ color: '#ffdc63' });

  const colors = BOARD_COLORS.map((color) => {
    const theme = COLOR_THEME[color];
    return {
      body: new MeshStandardMaterial({ color: theme.color, roughness: 0.51 }),
      emblem: new MeshStandardMaterial({ map: makeEmblem(theme.symbol, theme.rail, '#fff1cb') }),
    };
  });

  const byId = new Map<PieceId, { piece: Piece; pawn: Group; outline: Mesh }>();
  const byBody = new Map<Mesh, PieceId>();
  for (const { pieces } of players) {
    for (const piece of pieces) {
      const materials = colors[BOARD_COLORS.indexOf(piece.owner)]!;
      const pawn = new Group();
      const body = new Mesh(bodyGeometry, materials.body);
      body.castShadow = true;
      body.receiveShadow = true;
      byBody.set(body, piece.id);

      const emblem = new Mesh(emblemGeometry, materials.emblem);
      emblem.rotation.x = -Math.PI / 2;
      emblem.position.y = 0.802;
      const outline = new Mesh(outlineGeometry, readyMaterial);
      outline.rotation.x = -Math.PI / 2;
      outline.position.y = 0.012;
      outline.visible = false;

      const pose = poseFor(piece, piece.progress);
      pawn.position.copy(pose.position);
      pawn.scale.setScalar(pose.scale);
      pawn.add(body, emblem, outline);
      group.add(pawn);
      byId.set(piece.id, { piece, pawn, outline });
    }
  }

  let motion: { pawn: Group; route: readonly Pose[]; start: number; drawnAt: number; pieceId: PieceId } | undefined;

  return {
    group,
    bodies: [...byBody.keys()],
    visibleObjects() {
      return byId.size * 2 + Array.from(byId.values()).filter(({ outline }) => outline.visible).length;
    },
    pieceIdFor(body: Mesh) {
      return byBody.get(body);
    },
    showChoices(choices: readonly MoveChoice[], selected: PieceId | null) {
      const active = new Set(choices.map(({ pieceId }) => pieceId));
      for (const [id, { outline }] of byId) {
        outline.visible = active.has(id);
        outline.material = id === selected ? selectedMaterial : readyMaterial;
      }
    },
    animate(event: PieceMoved, atMs: number): number {
      const item = byId.get(event.pieceId)!;
      const route = [event.from, ...event.path].map((progress) => poseFor(item.piece, progress));
      motion = { pawn: item.pawn, route, start: atMs, drawnAt: atMs, pieceId: event.pieceId };
      return atMs + event.path.length * STEP_MS;
    },
    update(atMs: number): boolean {
      if (!motion || motion.drawnAt === atMs) return false;
      motion.drawnAt = atMs;
      const { pawn, route, start } = motion;
      const time = Math.max(0, atMs - start) / STEP_MS;
      const segment = Math.min(Math.floor(time), route.length - 2);
      const fraction = Math.min(1, time - segment);
      const from = route[segment]!;
      const to = route[segment + 1]!;
      pawn.position.lerpVectors(from.position, to.position, fraction);
      pawn.position.y += Math.sin(Math.PI * fraction) * 0.24;
      pawn.scale.setScalar(from.scale + (to.scale - from.scale) * fraction);
      if (time >= route.length - 1) motion = undefined;
      return true;
    },
    snapshot() {
      return {
        moving: motion?.pieceId ?? null,
        pieces: Array.from(byId, ([id, { pawn }]) => ({
          id,
          position: { x: pawn.position.x, y: pawn.position.y, z: pawn.position.z },
        })),
      };
    },
    dispose() {
      bodyGeometry.dispose();
      outlineGeometry.dispose();
      emblemGeometry.dispose();
      readyMaterial.dispose();
      selectedMaterial.dispose();
      for (const materials of colors) {
        materials.body.dispose();
        materials.emblem.map?.dispose();
        materials.emblem.dispose();
      }
    },
  };
}
