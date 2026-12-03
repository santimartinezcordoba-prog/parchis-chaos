import { PerspectiveCamera, Vector3, type Box3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const FIELD_OF_VIEW = 45;
const DEFAULT_POSITION = new Vector3(22, 30, 22);
const OVERHEAD_POSITION = new Vector3(0, DEFAULT_POSITION.length(), 0.001);
const ORBIT_MIN_POLAR = 0.32;
const ORBIT_MAX_POLAR = 1.03;
const FRAME_MARGIN = 1.07;

export function createBoardCamera(canvas: HTMLCanvasElement, bounds: Box3) {
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 240);
  camera.position.copy(DEFAULT_POSITION);

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minPolarAngle = ORBIT_MIN_POLAR;
  controls.maxPolarAngle = ORBIT_MAX_POLAR;

  const corners = [bounds.min.x, bounds.max.x].flatMap((x) =>
    [bounds.min.y, bounds.max.y].flatMap((y) =>
      [bounds.min.z, bounds.max.z].map((z) => new Vector3(x, y, z))));

  const direction = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const projected = new Vector3();
  const perspectivePosition = DEFAULT_POSITION.clone();
  const slopeY = Math.tan(FIELD_OF_VIEW * Math.PI / 360);
  let topDown = false;

  function frameBoard() {
    // All eight bounding corners must fit the current camera cone, including after a drag.
    direction.copy(camera.position).normalize();
    right.crossVectors(camera.up, direction).normalize();
    up.crossVectors(direction, right);
    const slopeX = slopeY * camera.aspect;

    let minimum = 0;
    for (const point of corners) {
      const apparentDistance = Math.max(Math.abs(point.dot(right)) / slopeX, Math.abs(point.dot(up)) / slopeY);
      minimum = Math.max(minimum, point.dot(direction) + FRAME_MARGIN * apparentDistance);
    }

    controls.minDistance = minimum;
    controls.maxDistance = Math.max(minimum * 1.55, DEFAULT_POSITION.length() * 1.5);
    camera.position.clampLength(controls.minDistance, controls.maxDistance);
  }

  function update() {
    // Zoom limits depend on both screen proportions and the current orbit angle.
    controls.update();
    frameBoard();
  }

  function setView(overhead: boolean, reset = false) {
    if (topDown === overhead && !reset) return;
    if (!topDown && overhead) perspectivePosition.copy(camera.position);

    topDown = overhead;
    controls.enableRotate = !topDown;
    controls.minPolarAngle = topDown ? 0 : ORBIT_MIN_POLAR;
    controls.maxPolarAngle = topDown ? 0 : ORBIT_MAX_POLAR;
    const position = reset ? DEFAULT_POSITION : perspectivePosition;
    camera.position.copy(topDown ? OVERHEAD_POSITION : position);
    frameBoard();
    update();
  }

  return {
    camera,
    resize(width: number, height: number) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      frameBoard();
      update();
    },
    update,
    setTopDown(overhead: boolean) {
      setView(overhead);
    },
    recenter() {
      setView(false, true);
    },
    snapshot() {
      camera.updateMatrixWorld();
      const { x, y, z } = camera.position;
      return {
        view: topDown ? 'top' : 'perspective',
        position: { x, y, z },
        framed: corners.every((point) => {
          projected.copy(point).project(camera);
          return Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && Math.abs(projected.z) <= 1;
        }),
      };
    },
    dispose() {
      controls.dispose();
    },
  };
}
