import { AmbientLight, Box3, DirectionalLight, PCFShadowMap, Scene, WebGLRenderer } from 'three';
import { createBoardCamera } from './board-camera';
import { createBoardMesh, disposeBoard } from './board-mesh';

export function createBoardScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The board is static in session 2, so the light's shadow map can be reused as the camera moves.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  const mesh = createBoardMesh();
  const cameraRig = createBoardCamera(canvas, new Box3().setFromObject(mesh.board));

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
  scene.add(ambient, sun, mesh.board);

  return {
    resize(width: number, height: number, pixelRatio: number): void {
      if (width <= 0 || height <= 0) return;
      cameraRig.resize(width, height);
      renderer.setPixelRatio(Math.min(pixelRatio, 2));
      renderer.setSize(width, height, false);
    },
    draw(): void {
      cameraRig.update();
      renderer.render(scene, cameraRig.camera);
    },
    setTopDown: cameraRig.setTopDown,
    recenter: cameraRig.recenter,
    snapshot() {
      const { calls, triangles } = renderer.info.render;
      return {
        calls,
        triangles,
        objects: mesh.objects,
        board: { common: mesh.commonCount, corridors: mesh.corridorCount, homes: mesh.homeCount },
        camera: cameraRig.snapshot(),
        viewport: { width: canvas.width, height: canvas.height },
      };
    },
    dispose(): void {
      cameraRig.dispose();
      disposeBoard(mesh.board);
      sun.dispose();
      renderer.dispose();
    },
  };
}

export type BoardScene = ReturnType<typeof createBoardScene>;
