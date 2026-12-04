import { init as initRapier } from '@dimforge/rapier3d-compat';
import './style.css';
import { SceneClock } from './app/scene-clock';
import { fillBoardLegend } from './app/board-legend';
import { required } from './app/dom';
import { attachOnlineMenu } from './app/online-menu';
import { createLocalGame } from './app/local-game';
import { createGame } from './core/rules';
import type { Action, GameState } from './core/types';
import { createBoardScene, type BoardScene } from './render/board-scene';

type GameSnapshot = ReturnType<BoardScene['snapshot']> & ReturnType<BoardScene['inspection']>
  & ReturnType<ReturnType<typeof createLocalGame>['snapshot']> & {
    revision: number;
    elapsedMs: number;
    frames: number;
    fps: number | null;
  };

function startScene(scene: BoardScene, state: GameState, viewport: HTMLElement, canvas: HTMLCanvasElement): () => void {
  const diagnostics = required<HTMLElement>('#diagnostics');
  const toggle = required<HTMLButtonElement>('.diagnostic-toggle');
  const status = required<HTMLElement>('.scene-status');
  const viewStatus = required<HTMLElement>('.view-status');
  const topButton = required<HTMLButtonElement>('.view-toggle');
  const resetButton = required<HTMLButtonElement>('.view-reset');
  let topDown = false;
  const metrics = {
    fps: required<HTMLElement>('[data-metric="fps"]'),
    frames: required<HTMLElement>('[data-metric="frames"]'),
    calls: required<HTMLElement>('[data-metric="calls"]'),
    triangles: required<HTMLElement>('[data-metric="triangles"]'),
    objects: required<HTMLElement>('[data-metric="objects"]'),
    revision: required<HTMLElement>('[data-metric="revision"]'),
  };

  const clock = new SceneClock();
  const viewer = required<HTMLElement>('.viewer');
  const game = createLocalGame(state, seedFromEnvironment, scene, clock, canvas, viewer);
  const releaseMenu = attachOnlineMenu(viewer, seedFromEnvironment, game);
  const numberFormat = new Intl.NumberFormat('es-ES');
  let frameCount = 0;
  let fps: number | null = null;
  let sampleStartedAt: number | undefined;
  let sampledFrames = 0;
  let frameRequest: number;

  function metricsSnapshot() {
    return { ...scene.snapshot(), revision: game.revision, elapsedMs: clock.elapsedMs, frames: frameCount, fps };
  }

  function showMetrics(): void {
    if (diagnostics.hidden) return;
    const values = metricsSnapshot();
    for (const key of Object.keys(metrics) as (keyof typeof metrics)[]) {
      const value = values[key];
      metrics[key].textContent = value === null ? '—' : numberFormat.format(value);
    }
  }

  function toggleDiagnostics(): void {
    diagnostics.hidden = !diagnostics.hidden;
    toggle.setAttribute('aria-expanded', String(!diagnostics.hidden));
    showMetrics();
  }

  function updateViewLabel(): void {
    topButton.setAttribute('aria-pressed', String(topDown));
    viewStatus.textContent = topDown ? 'Vista cenital' : 'Perspectiva';
  }

  function toggleTopDown(): void {
    topDown = !topDown;
    scene.setTopDown(topDown);
    updateViewLabel();
  }

  function recenter(): void {
    topDown = false;
    scene.recenter();
    updateViewLabel();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'F3') {
      event.preventDefault();
      toggleDiagnostics();
    } else if (event.key.toLowerCase() === 'r') {
      recenter();
    } else if (event.code === 'Space'
      && !(event.target instanceof HTMLElement && event.target.closest('button, a, input, select, textarea, summary'))) {
      event.preventDefault();
      game.roll();
    }
  }

  function paint() {
    game.update();
    scene.draw(clock.elapsedMs);
  }

  function frame(timestampMs: number): void {
    clock.frame(timestampMs);
    paint();
    frameCount += 1;

    sampleStartedAt ??= timestampMs;
    const sampleDuration = timestampMs - sampleStartedAt;
    if (sampleDuration >= 500) {
      fps = Math.round((sampledFrames * 1000) / sampleDuration);
      sampleStartedAt = timestampMs;
      sampledFrames = 0;
      showMetrics();
    }
    sampledFrames += 1;
    frameRequest = requestAnimationFrame(frame);
  }

  function resize(): void {
    scene.resize(viewport.clientWidth, viewport.clientHeight, window.devicePixelRatio);
    paint();
    showMetrics();
  }

  const resizeObserver = new ResizeObserver(resize);
  resize();
  resizeObserver.observe(viewport);
  frameRequest = requestAnimationFrame(frame);
  toggle.disabled = false;
  toggle.addEventListener('click', toggleDiagnostics);
  topButton.disabled = false;
  topButton.addEventListener('click', toggleTopDown);
  resetButton.disabled = false;
  resetButton.addEventListener('click', recenter);
  document.addEventListener('keydown', onKeydown);
  status.textContent = 'WebGL activo';
  status.dataset.ready = 'true';

  if (import.meta.env.DEV) {
    const snapshot = (): GameSnapshot => ({ ...metricsSnapshot(), ...game.snapshot(), ...scene.inspection() });
    window.chaos = {
      snapshot,
      dispatch: game.dispatch,
      adelantar(ms: number) {
        clock.advanceBy(ms);
        paint();
        showMetrics();
        return snapshot();
      },
    };
  }

  return () => {
    cancelAnimationFrame(frameRequest);
    resizeObserver.disconnect();
    toggle.removeEventListener('click', toggleDiagnostics);
    topButton.removeEventListener('click', toggleTopDown);
    resetButton.removeEventListener('click', recenter);
    document.removeEventListener('keydown', onKeydown);
    delete window.chaos;
    game.dispose();
    releaseMenu();
    scene.dispose();
  };
}

declare global {
  interface Window {
    chaos?: {
      snapshot(): GameSnapshot;
      adelantar(ms: number): GameSnapshot;
      dispatch(action: Action): boolean;
    };
  }
}

fillBoardLegend(required('.route-list'), required('.tile-list'));

const canvas = required<HTMLCanvasElement>('.viewport canvas');
const viewport = required<HTMLElement>('.viewport');

function seedFromEnvironment(): number {
  if (import.meta.env.DEV) {
    const requested = new URLSearchParams(location.search).get('seed');
    if (requested !== null && /^\d+$/.test(requested)) {
      const seed = Number(requested);
      if (Number.isSafeInteger(seed) && seed <= 0xffff_ffff) return seed;
    }
  }
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

async function initialize() {
  try {
    await initRapier();
    const state = createGame(seedFromEnvironment());
    const stop = startScene(createBoardScene(canvas, state.players), state, viewport, canvas);
    if (import.meta.hot) import.meta.hot.dispose(stop);
  } catch (error) {
    console.error(error);
    canvas.hidden = true;
    required<HTMLElement>('.match-menu').hidden = true;
    const message = required<HTMLElement>('.scene-error');
    message.textContent = 'No se pudo iniciar la escena 3D. Comprueba que tu navegador admite WebGL 2.';
    message.hidden = false;
    required<HTMLElement>('.scene-status').textContent = 'Escena no disponible';
  }
}

void initialize();
