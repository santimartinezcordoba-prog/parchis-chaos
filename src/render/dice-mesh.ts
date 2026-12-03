import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FACE_ORDER = [3, 4, 1, 6, 2, 5] as const;
const FACE_NORMALS = [
  new Vector3(1, 0, 0), new Vector3(-1, 0, 0),
  new Vector3(0, 1, 0), new Vector3(0, -1, 0),
  new Vector3(0, 0, 1), new Vector3(0, 0, -1),
];
const UP = new Vector3(0, 1, 0);

const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

function faceTexture(value: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo crear la cara del dado.');
  context.fillStyle = '#fff0d6';
  context.fillRect(0, 0, 32, 32);
  context.fillStyle = '#f2cb9a';
  context.fillRect(0, 29, 32, 3);
  context.fillRect(29, 0, 3, 29);
  context.fillStyle = value === 1 ? '#ac384f' : '#392c4e';
  for (const [col, row] of PIPS[value]!) {
    context.fillRect(6 + col * 8, 6 + row * 8, 4, 4);
  }
  const map = new CanvasTexture(canvas);
  map.magFilter = NearestFilter;
  map.colorSpace = SRGBColorSpace;
  return map;
}

export function createDiceMesh() {
  const geometry = new RoundedBoxGeometry(1.42, 1.42, 1.42, 1, 0.16);
  const materials = FACE_ORDER.map((value) => new MeshStandardMaterial({ map: faceTexture(value), roughness: 0.58 }));
  const mesh = new Mesh(geometry, materials);
  mesh.position.set(-5.3, 0.71, 0);
  mesh.rotation.y = Math.PI / 8;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  let face: number | null = null;

  return {
    mesh,
    show(value: number): void {
      const normal = FACE_NORMALS[FACE_ORDER.findIndex((number) => number === value)]!;
      mesh.quaternion.setFromUnitVectors(normal, UP);
      mesh.rotateOnWorldAxis(UP, Math.PI / 8);
      face = value;
    },
    get face() {
      return face;
    },
    dispose(): void {
      geometry.dispose();
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
