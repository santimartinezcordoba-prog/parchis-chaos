import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  GridHelper,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  NearestMipmapNearestFilter,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FIELD_OF_VIEW = 45;
const GRID_SIZE = 20;
const GRID_DIVISIONS = 20;

function makeCubeTexture(): CanvasTexture {
  const tile = document.createElement('canvas');
  tile.width = 32;
  tile.height = 32;
  const pixels = tile.getContext('2d');
  if (!pixels) throw new Error('No se pudo crear la textura del cubo.');

  pixels.fillStyle = '#ffc32f';
  pixels.fillRect(0, 0, 32, 32);
  pixels.fillStyle = '#e08b22';
  pixels.fillRect(2, 2, 28, 28);
  pixels.fillStyle = '#ffcb3e';
  pixels.fillRect(3, 3, 26, 26);
  pixels.fillStyle = '#ffdf73';
  pixels.fillRect(5, 5, 22, 1);
  pixels.fillRect(5, 6, 1, 21);

  pixels.fillStyle = '#945022';
  const pattern = [
    '00000100000',
    '00001110000',
    '00011011000',
    '00110001100',
    '01100000110',
    '11001010011',
    '01100000110',
    '00110001100',
    '00011011000',
    '00001110000',
    '00000100000',
  ];
  pattern.forEach((row, y) => {
    Array.from(row).forEach((value, x) => {
      if (value === '1') pixels.fillRect(5 + x * 2, 5 + y * 2, 2, 2);
    });
  });

  const texture = new CanvasTexture(tile);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestMipmapNearestFilter;
  return texture;
}

export function createCubeScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 120);
  camera.position.set(22, 30, 22);
  camera.lookAt(0, 1, 0);

  const ambient = new AmbientLight(0xd0bcff, 1.65);
  const sun = new DirectionalLight(0xffefd3, 2.6);
  sun.position.set(-7, 17, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 35;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  scene.add(ambient, sun);

  const baseGeometry = new BoxGeometry(GRID_SIZE + 0.35, 0.65, GRID_SIZE + 0.35);
  const baseMaterial = new MeshStandardMaterial({ color: new Color('#30284d'), roughness: 0.88 });
  const base = new Mesh(baseGeometry, baseMaterial);
  base.position.y = -0.325;
  base.receiveShadow = true;

  const grid = new GridHelper(GRID_SIZE, GRID_DIVISIONS, 0xa191db, 0x74648f);
  grid.position.y = 0.006;
  grid.material.opacity = 0.54;
  grid.material.transparent = true;

  const cubeTexture = makeCubeTexture();
  const cubeGeometry = new RoundedBoxGeometry(5.8, 5.8, 5.8, 2, 0.24);
  const cubeMaterial = new MeshStandardMaterial({ map: cubeTexture, roughness: 0.49 });
  const cube = new Mesh(cubeGeometry, cubeMaterial);
  cube.position.y = 4.65;
  cube.castShadow = true;
  scene.add(base, grid, cube);

  let objects = 0;
  scene.traverse((object) => {
    if (object instanceof Mesh || object instanceof GridHelper) objects += 1;
  });

  return {
    fieldOfView: FIELD_OF_VIEW,
    resize(width: number, height: number, pixelRatio: number): void {
      if (width <= 0 || height <= 0) return;
      camera.aspect = width / height;
      camera.zoom = Math.min(1, camera.aspect * 0.9);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(pixelRatio, 2));
      renderer.setSize(width, height, false);
    },
    draw(elapsedMs: number): void {
      const seconds = elapsedMs / 1000;
      cube.rotation.set(0.23 + Math.sin(seconds * 0.6) * 0.16, 0.24 + seconds * 0.64, -0.15);
      renderer.render(scene, camera);
    },
    snapshot() {
      const { calls, triangles } = renderer.info.render;
      return {
        calls,
        triangles,
        objects,
        cubeRotation: { x: cube.rotation.x, y: cube.rotation.y, z: cube.rotation.z },
        viewport: { width: canvas.width, height: canvas.height },
      };
    },
    dispose(): void {
      grid.dispose();
      baseGeometry.dispose();
      baseMaterial.dispose();
      cubeGeometry.dispose();
      cubeMaterial.dispose();
      cubeTexture.dispose();
      sun.dispose();
      renderer.dispose();
    },
  };
}

export type CubeScene = ReturnType<typeof createCubeScene>;
