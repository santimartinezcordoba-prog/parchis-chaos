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
import type { Piece, PieceCaptured, PieceId, PieceMoved, Player, Progress } from '../core/types';
import { GOAL_HEIGHT, HOME_FLOOR, HOME_SLOTS, TILE_HEIGHT, homeLayout } from './board-layout';
import { makeEmblem, worldPoint } from './board-print';
import { COLOR_THEME } from './board-theme';

const STEP_MS = 165;
const CAPTURE_MS = 380;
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
type PawnMotion = {
  pawn: Group; route: readonly Pose[]; start: number; end: number;
  stepMs: number; lift: number; pieceId: PieceId;
};

function layoutPlayers(players: readonly Player[]) {
  const positions = new Map<PieceId, Pose>();
  const safeGroups = new Map<BoardPosition, Piece[]>();
  for (const { pieces } of players) {
    for (const piece of pieces) {
      const point = pointForProgress(piece, piece.progress);
      if (point?.zone === 'common' && point.kind === 'safe') {
        const occupants = safeGroups.get(point) ?? [];
        occupants.push(piece);
        safeGroups.set(point, occupants);
      } else {
        positions.set(piece.id, poseFor(piece, piece.progress));
      }
    }
  }

  for (const occupants of safeGroups.values()) {
    const columns = Math.ceil(Math.sqrt(occupants.length));
    const rows = Math.ceil(occupants.length / columns);
    const spacing = 0.9 / columns;
    occupants.forEach((piece, index) => {
      const pose = poseFor(piece, piece.progress);
      pose.position.x += (index % columns - (columns - 1) / 2) * spacing;
      pose.position.z += (Math.floor(index / columns) - (rows - 1) / 2) * spacing;
      pose.scale = columns === 1 ? 1 : spacing / 0.66;
      positions.set(piece.id, pose);
    });
  }
  return positions;
}

function applyPose(pawn: Group, pose: Pose) {
  pawn.position.copy(pose.position);
  pawn.scale.setScalar(pose.scale);
}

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
  const shieldMaterial = new MeshBasicMaterial({ color: '#83e7ff', transparent: true, opacity: 0.9 });
  const trapMaterial = new MeshBasicMaterial({ color: '#ff9b72' });

  const colors = BOARD_COLORS.map((color) => {
    const theme = COLOR_THEME[color];
    return {
      body: new MeshStandardMaterial({ color: theme.color, roughness: 0.51 }),
      emblem: new MeshStandardMaterial({ map: makeEmblem(theme.symbol, theme.rail, '#fff1cb') }),
    };
  });

  const byId = new Map<PieceId, { piece: Piece; pawn: Group; outline: Mesh; shield: Mesh; trap: Mesh }>();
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

      const shield = new Mesh(outlineGeometry, shieldMaterial);
      shield.rotation.x = -Math.PI / 2;
      shield.position.y = 0.43;
      shield.visible = false;
      const trap = new Mesh(outlineGeometry, trapMaterial);
      trap.rotation.x = -Math.PI / 2;
      trap.position.y = 0.16;
      trap.visible = false;

      applyPose(pawn, poseFor(piece, piece.progress));
      pawn.add(body, emblem, outline, shield, trap);
      group.add(pawn);
      byId.set(piece.id, { piece, pawn, outline, shield, trap });
    }
  }

  let motions: PawnMotion[] = [];
  let drawnAt = -1;

  function settle(players: readonly Player[]) {
    motions = [];
    const positions = layoutPlayers(players);
    for (const [id, { pawn }] of byId) pawn.visible = positions.has(id);
    for (const { pieces } of players) {
      for (const piece of pieces) {
        const item = byId.get(piece.id)!;
        applyPose(item.pawn, positions.get(piece.id)!);
        item.shield.visible = piece.shieldExpiry !== null;
        item.trap.visible = piece.trapExpiry !== null;
      }
    }
  }

  return {
    group,
    bodies: [...byBody.keys()],
    settle,
    visibleObjects() {
      let count = 0;
      for (const { pawn, outline, shield, trap } of byId.values()) {
        if (pawn.visible) count += 2 + Number(outline.visible) + Number(shield.visible) + Number(trap.visible);
      }
      return count;
    },
    pieceIdFor(body: Mesh) {
      return byBody.get(body);
    },
    showChoices(choices: readonly PieceId[], selected: PieceId | null) {
      const active = new Set(choices);
      for (const [id, { outline }] of byId) {
        outline.visible = active.has(id);
        outline.material = id === selected ? selectedMaterial : readyMaterial;
      }
    },
    animate(events: readonly (PieceMoved | PieceCaptured)[], atMs: number): number {
      const pendingPoses = new Map<PieceId, Pose>();
      let start = atMs;
      drawnAt = -1;
      motions = events.map((event) => {
        const { piece, pawn } = byId.get(event.pieceId)!;
        const origin = pendingPoses.get(piece.id) ?? { position: pawn.position.clone(), scale: pawn.scale.x };
        const steps: readonly Progress[] = event.type === 'PIECE_CAPTURED' ? ['HOME'] : event.path;
        const path = steps.map((step) => poseFor(piece, step));
        const stepMs = event.type === 'PIECE_CAPTURED' || event.cause === 'swap' ? CAPTURE_MS : STEP_MS;
        const lift = event.type === 'PIECE_CAPTURED' || event.cause === 'swap' ? 1.3 : event.cause === 'portal' ? 0.72 : 0.24;
        const end = start + path.length * stepMs;
        const motion = { pawn, route: [origin, ...path], start, end, stepMs, lift, pieceId: event.pieceId };
        start = end;
        pendingPoses.set(piece.id, path.at(-1)!);
        return motion;
      });
      return start;
    },
    update(atMs: number): boolean {
      if (!motions.length || drawnAt === atMs) return false;
      drawnAt = atMs;
      while (motions[0] && atMs >= motions[0].end) {
        const done = motions.shift()!;
        applyPose(done.pawn, done.route.at(-1)!);
      }
      const motion = motions[0];
      if (!motion) return true;
      const time = Math.max(0, atMs - motion.start) / motion.stepMs;
      const segment = Math.floor(time);
      const fraction = time - segment;
      const from = motion.route[segment]!;
      const to = motion.route[segment + 1]!;
      motion.pawn.position.lerpVectors(from.position, to.position, fraction);
      motion.pawn.position.y += Math.sin(Math.PI * fraction) * motion.lift;
      motion.pawn.scale.setScalar(from.scale + (to.scale - from.scale) * fraction);
      return true;
    },
    snapshot() {
      return {
        moving: motions[0]?.pieceId ?? null,
        pieces: Array.from(byId).filter(([, { pawn }]) => pawn.visible).map(([id, { pawn }]) => ({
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
      shieldMaterial.dispose();
      trapMaterial.dispose();
      for (const materials of colors) {
        materials.body.dispose();
        materials.emblem.map?.dispose();
        materials.emblem.dispose();
      }
    },
  };
}
