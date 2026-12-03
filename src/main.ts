import './style.css';
import { SceneClock } from './app/scene-clock';
import { fillBoardLegend } from './app/board-legend';
import { createBoardScene, type BoardScene } from './render/board-scene';

type SceneSnapshot = ReturnType<BoardScene['snapshot']> & {
  elapsedMs: number;
  frames: number;
  fps: number | null;
};

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Falta el elemento ${selector}.`);
  return element;
}

function startScene(scene: BoardScene, viewport: HTMLElement): () => void {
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
  };

  const clock = new SceneClock();
  const numberFormat = new Intl.NumberFormat('es-ES');
  let frameCount = 0;
  let fps: number | null = null;
  let sampleStartedAt: number | undefined;
  let sampledFrames = 0;
  let frameRequest: number;

  function snapshot(): SceneSnapshot {
    return { ...scene.snapshot(), elapsedMs: clock.elapsedMs, frames: frameCount, fps };
  }

  function showMetrics(): void {
    if (diagnostics.hidden) return;
    const values = snapshot();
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
    }
  }

  function frame(timestampMs: number): void {
    clock.frame(timestampMs);
    scene.draw();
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
    scene.draw();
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
    window.chaos = {
      snapshot,
      adelantar(ms: number) {
        clock.advanceBy(ms);
        scene.draw();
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
    scene.dispose();
  };
}

declare global {
  interface Window {
    chaos?: {
      snapshot(): SceneSnapshot;
      adelantar(ms: number): SceneSnapshot;
    };
  }
}

fillBoardLegend(required('.route-list'), required('.tile-list'));

const canvas = required<HTMLCanvasElement>('.viewport canvas');
const viewport = required<HTMLElement>('.viewport');

try {
  const stop = startScene(createBoardScene(canvas), viewport);
  if (import.meta.hot) import.meta.hot.dispose(stop);
} catch (error) {
  console.error(error);
  canvas.hidden = true;
  const message = required<HTMLElement>('.scene-error');
  message.textContent = 'No se pudo iniciar la escena 3D. Comprueba que tu navegador admite WebGL 2.';
  message.hidden = false;
  required<HTMLElement>('.scene-status').textContent = 'WebGL no disponible';
}
