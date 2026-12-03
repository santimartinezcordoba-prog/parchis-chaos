import type { BoardPosition } from '../core/board';
import { applyAction, legalActions } from '../core/rules';
import type { Action, GameState, PieceId } from '../core/types';
import type { BoardScene } from '../render/board-scene';
import { COLOR_THEME } from '../render/board-theme';
import { pointForProgress } from '../render/piece-mesh';
import { createGameHud, describePosition, type RollDisplay } from './game-hud';
import type { SceneClock } from './scene-clock';

const CLICK_DISTANCE_PX = 7;

export function createLocalGame(
  start: GameState, scene: BoardScene, clock: SceneClock, canvas: HTMLCanvasElement, panel: HTMLElement,
) {
  let state = start;
  let selected: PieceId | null = null;
  let lastRoll: RollDisplay | null = null;
  let busy: { until: number; seat: number; round: number } | null = null;
  let notice = 'Con un 5 puedes sacar una ficha de casa.';
  let pointer: { id: number; x: number; y: number } | null = null;
  const hud = createGameHud(panel, state.players);

  function selectionDestination(): BoardPosition | undefined {
    const choice = state.legalChoices.find(({ pieceId }) => pieceId === selected);
    const piece = state.players[state.currentSeat]!.pieces.find(({ id }) => id === selected);
    return choice && piece ? pointForProgress(piece, choice.to) : undefined;
  }

  function refresh(): void {
    const player = state.players[state.currentSeat]!;
    const choices = busy ? [] : state.legalChoices;
    const destinations = new Map<BoardPosition, boolean>();
    for (const choice of choices) {
      const piece = player.pieces.find(({ id }) => id === choice.pieceId)!;
      const point = pointForProgress(piece, choice.to)!;
      destinations.set(point, choice.pieceId === selected || destinations.get(point) === true);
    }
    scene.showChoices(choices, selected, destinations);

    const selectedChoice = choices.find(({ pieceId }) => pieceId === selected);
    const selectedPiece = player.pieces.find(({ id }) => id === selected);
    const message = busy ? 'La ficha está en movimiento.'
      : selectedChoice && selectedPiece ? `Confirma el movimiento a ${describePosition(selectedPiece, selectedChoice.to).toLowerCase()}.`
      : state.phase === 'SELECT_MOVE' ? 'Elige una ficha iluminada en el tablero o en la lista.'
      : notice;

    hud.render({
      state, lastRoll, selected, choices, message,
      seat: busy?.seat ?? state.currentSeat,
      round: busy?.round ?? state.round,
      busy: busy !== null,
    });
  }

  function dispatch(action: Action): boolean {
    if (busy) return false;
    const before = state;
    const result = applyAction(before, action);
    if (!result.ok) return false;
    state = result.state;
    selected = null;

    for (const event of result.events) {
      if (event.type === 'DICE_ROLLED') {
        lastRoll = { value: event.value, seat: event.seat };
        scene.showRoll(event.value);
        if (state.phase === 'PRE_ROLL') {
          const color = before.players[event.seat]!.color;
          notice = `${COLOR_THEME[color].name} sacó un ${event.value} y pasa turno.`;
        }
      } else {
        const until = scene.animateMove(event, clock.elapsedMs);
        busy = { until, seat: before.currentSeat, round: before.round };
        const player = before.players[before.currentSeat]!;
        const piece = player.pieces.find(({ id }) => id === event.pieceId)!;
        const to = event.path.at(-1)!;
        notice = `${COLOR_THEME[player.color].name} · Ficha ${piece.slot + 1} a ${describePosition(piece, to).toLowerCase()}.`;
      }
    }

    refresh();
    return true;
  }

  function roll(): void {
    const action = legalActions(state)[0];
    if (action?.type === 'ROLL') dispatch(action);
  }

  function select(id: PieceId): void {
    if (busy || !state.legalChoices.some(({ pieceId }) => pieceId === id)) return;
    selected = id;
    refresh();
  }

  function confirm(): void {
    const request = legalActions(state).find((action) => action.type === 'MOVE' && action.pieceId === selected);
    if (request) dispatch(request);
  }

  function pointerDown(event: PointerEvent): void {
    pointer = event.isPrimary && event.button === 0
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null;
  }

  function pointerMove(event: PointerEvent): void {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > CLICK_DISTANCE_PX) pointer = null;
  }

  function pointerUp(event: PointerEvent): void {
    pointerMove(event);
    const clicked = pointer?.id === event.pointerId;
    pointer = null;
    if (!clicked || busy) return;

    const hit = scene.pick(event.clientX, event.clientY);
    if (hit?.kind === 'piece') select(hit.id);
    else if (hit?.kind === 'dice') roll();
    else if (hit?.kind === 'destination' && hit.point === selectionDestination()) confirm();
  }

  function cancelPointer(): void {
    pointer = null;
  }

  const chooseSlot = hud.pieceButtons.map((_, index) => () => {
    const piece = state.players[state.currentSeat]!.pieces[index];
    if (piece) select(piece.id);
  });
  hud.pieceButtons.forEach((button, index) => button.addEventListener('click', chooseSlot[index]!));
  hud.roll.addEventListener('click', roll);
  hud.move.addEventListener('click', confirm);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', cancelPointer);
  refresh();

  return {
    roll,
    dispatch,
    get revision() {
      return state.revision;
    },
    snapshot() {
      return { game: structuredClone(state), selected };
    },
    update(): void {
      if (!busy || clock.elapsedMs < busy.until) return;
      busy = null;
      refresh();
    },
    dispose(): void {
      hud.pieceButtons.forEach((button, index) => button.removeEventListener('click', chooseSlot[index]!));
      hud.roll.removeEventListener('click', roll);
      hud.move.removeEventListener('click', confirm);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', cancelPointer);
      hud.dispose();
    },
  };
}
