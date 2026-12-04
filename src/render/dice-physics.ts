import { ColliderDesc, RigidBodyDesc, World } from '@dimforge/rapier3d-compat';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { createDiceMesh, DIE_EDGE } from './dice-mesh';

const HALF_TRAY = 1.65;
const TRAY_FLOOR = 0.12;
const WALL = 0.1;
const WALL_HEIGHT = 0.36;
const DT = 1 / 60;
const SETTLE_AT = 760;
const ROLL_MS = 970;
const REST = new Vector3(0, DIE_EDGE / 2 + TRAY_FLOOR, 0);

export function createDicePhysics() {
  const visual = createDiceMesh();
  const tray = new Group();
  tray.position.set(-5.3, 0, 0);
  const world = new World({ x: 0, y: -16, z: 0 });
  world.timestep = DT;

  const materials = [
    new MeshStandardMaterial({ color: '#58406b', roughness: 0.75 }),
    new MeshStandardMaterial({ color: '#aa83b4', roughness: 0.68 }),
  ];

  function addTrayBlock(x: number, y: number, z: number, width: number, height: number, depth: number, wall = false) {
    const mesh = new Mesh(new BoxGeometry(width, height, depth), materials[wall ? 1 : 0]);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    tray.add(mesh);
    world.createCollider(ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
      .setTranslation(x, y, z).setRestitution(0.35).setFriction(0.62));

    // The visible rim is low. Taller invisible rails keep a jumping die inside the tray.
    if (wall) {
      world.createCollider(ColliderDesc.cuboid(width / 2, 1, depth / 2)
        .setTranslation(x, 1.36, z).setRestitution(0.33));
    }
  }

  const size = 2 * HALF_TRAY + WALL * 2;
  addTrayBlock(0, TRAY_FLOOR / 2, 0, size, TRAY_FLOOR, size);
  for (const sign of [-1, 1]) {
    const edge = (HALF_TRAY + WALL / 2) * sign;
    addTrayBlock(edge, WALL_HEIGHT / 2 + TRAY_FLOOR, 0, WALL, WALL_HEIGHT, size, true);
    addTrayBlock(0, WALL_HEIGHT / 2 + TRAY_FLOOR, edge, 2 * HALF_TRAY, WALL_HEIGHT, WALL, true);
  }

  const body = world.createRigidBody(RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.85));
  const half = DIE_EDGE / 2;
  world.createCollider(ColliderDesc.cuboid(half, half, half).setRestitution(0.36).setFriction(0.72), body);

  const intermediatePosition = new Vector3();
  const intermediateOrientation = new Quaternion();
  const targetOrientation = new Quaternion();
  let active: { value: number; started: number; steps: number; lastTime: number } | null = null;
  let face: number | null = null;
  let physicsSteps = 0;

  function placeAtRest(value: number | null) {
    visual.mesh.position.copy(REST);
    visual.mesh.quaternion.copy(visual.orientation(value ?? 1, targetOrientation));
    face = value;
    active = null;
  }

  placeAtRest(null);
  tray.add(visual.mesh);

  return {
    mesh: visual.mesh,
    tray,
    start(value: number, atMs: number): number {
      active = { value, started: atMs, steps: 0, lastTime: -1 };
      face = null;
      body.setTranslation({ x: -0.26, y: REST.y + 0.22, z: 0.1 }, true);
      body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      body.setLinvel({ x: 2.7, y: 4.1 + value * 0.16, z: value % 2 === 0 ? 1.4 : -1.4 }, true);
      body.setAngvel({ x: 10 + value, y: 8, z: 12 - value }, true);
      return atMs + ROLL_MS;
    },
    update(atMs: number): boolean {
      if (!active || active.lastTime === atMs) return false;
      active.lastTime = atMs;
      const elapsed = Math.max(0, atMs - active.started);
      const steps = Math.floor(Math.min(elapsed, SETTLE_AT) / (DT * 1000));
      while (active.steps < steps) {
        world.step();
        active.steps += 1;
        physicsSteps += 1;
      }
      const position = body.translation();
      const rotation = body.rotation();
      intermediatePosition.set(position.x, position.y, position.z);
      intermediateOrientation.set(rotation.x, rotation.y, rotation.z, rotation.w);
      if (elapsed < SETTLE_AT) {
        visual.mesh.position.copy(intermediatePosition);
        visual.mesh.quaternion.copy(intermediateOrientation);
      } else {
        const blend = Math.min(1, (elapsed - SETTLE_AT) / (ROLL_MS - SETTLE_AT));
        visual.mesh.position.lerpVectors(intermediatePosition, REST, blend);
        visual.mesh.quaternion.slerpQuaternions(intermediateOrientation, visual.orientation(active.value, targetOrientation), blend);
      }
      return true;
    },
    showFace: placeAtRest,
    settle() {
      if (active) placeAtRest(active.value);
    },
    reset() {
      physicsSteps = 0;
      placeAtRest(null);
    },
    snapshot() {
      return {
        dieFace: face,
        diceInMotion: active !== null,
        physicsSteps,
        dicePosition: { x: visual.mesh.position.x, y: visual.mesh.position.y, z: visual.mesh.position.z },
      };
    },
    dispose() {
      world.free();
      visual.dispose();
      for (const child of tray.children) if (child instanceof Mesh && child !== visual.mesh) child.geometry.dispose();
      materials.forEach((material) => material.dispose());
    },
  };
}
