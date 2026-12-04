import { tileAt, type BoardPosition } from '../core/board';
import { chooseBotAction } from '../core/bots';
import { currentPlayer } from '../core/movement';
import { applyAction, createGame, legalActions } from '../core/rules';
import type { Action, DomainEvent, GameState, ItemAction, PieceId, TileEffect } from '../core/types';
import type { BoardScene } from '../render/board-scene';
import { COLOR_THEME } from '../render/board-theme';
import { pointForProgress } from '../render/piece-mesh';
import { createGameHud, describePosition, ITEM_LABEL, type MatchMode, type RollDisplay } from './game-hud';
import { BOT_DECISION_MS, COUNTDOWN_MS, HUMAN_DECISION_MS } from './match-timing';
import type { SceneClock } from './scene-clock';

const CLICK_DISTANCE_PX = 7;

const EFFECT_LABEL: Record<TileEffect, string> = {
  bomb: 'la bomba', portal: 'el portal', box: 'la caja', trap: 'la trampa', mine: 'la mina',
};

export function createLocalGame(
  startState: GameState, seedForMatch: () => number, scene: BoardScene, clock: SceneClock,
  canvas: HTMLCanvasElement, viewer: HTMLElement,
) {
  let state = startState;
  let mode: MatchMode = 'menu';
  let countdownUntil = 0;
  let startedAt = 0;
  let durationMs = 0;
  let deadline = Infinity;
  let selected: PieceId | null = null;
  let mineTarget: number | null = null;
  let itemMode = false;
  let lastRoll: RollDisplay | null = null;
  let busy: { until: number; seat: number; round: number; kind: 'roll' | 'move' } | null = null;
  let notice = 'Con un 5 puedes sacar una ficha de casa.';
  let pointer: { id: number; x: number; y: number } | null = null;
  let dirty = true;
  let lastSeconds: number | null = null;
  let lastCounting: number | null = null;
  const hud = createGameHud(viewer, state.players);

  function canControl(): boolean {
    return mode === 'playing' && busy === null && currentPlayer(state).kind === 'human' && state.phase !== 'FINISHED';
  }

  function availableItems(): readonly ItemAction[] {
    return canControl() ? legalActions(state).filter((action) => action.type === 'USE_ITEM') : [];
  }

  function clearSelection() {
    selected = null;
    mineTarget = null;
    itemMode = false;
  }

  function pendingAction(items: readonly ItemAction[]): Action | null {
    if (itemMode) {
      return items.find((action) => action.item === 'SHIELD' ? action.pieceId === selected : action.tileIndex === mineTarget) ?? null;
    }
    const choice = state.legalChoices.find(({ pieceId }) => pieceId === selected);
    return choice ? { type: 'MOVE', actor: state.currentSeat, pieceId: choice.pieceId } : null;
  }

  function selectionDestination(): BoardPosition | undefined {
    if (itemMode) return mineTarget === null ? undefined : tileAt(mineTarget);
    const choice = state.legalChoices.find(({ pieceId }) => pieceId === selected);
    const piece = currentPlayer(state).pieces.find(({ id }) => id === selected);
    return choice && piece ? pointForProgress(piece, choice.to) : undefined;
  }

  function refresh(): void {
    dirty = false;
    const player = currentPlayer(state);
    const human = canControl();
    const items = availableItems();
    const choices = human && !itemMode ? state.legalChoices : [];
    const destinations = new Map<BoardPosition, boolean>();
    const pieces: PieceId[] = [];
    for (const choice of choices) {
      const piece = player.pieces.find(({ id }) => id === choice.pieceId)!;
      const point = pointForProgress(piece, choice.to)!;
      destinations.set(point, choice.pieceId === selected || destinations.get(point) === true);
      pieces.push(choice.pieceId);
    }
    if (itemMode) {
      for (const action of items) {
        if (action.item === 'SHIELD') pieces.push(action.pieceId);
        else destinations.set(tileAt(action.tileIndex), action.tileIndex === mineTarget);
      }
    }
    scene.showChoices(pieces, selected, destinations);

    const pending = human ? pendingAction(items) : null;
    let message = notice;
    if (busy) message = busy.kind === 'roll' ? 'El dado está rodando.' : 'Las fichas están en movimiento.';
    else if (itemMode) message = player.inventory === 'MINE'
      ? 'Elige una casilla iluminada para colocar la mina.'
      : 'Elige la ficha que llevará el escudo.';
    else if (human && state.phase === 'SELECT_MOVE') {
      const piece = player.pieces.find(({ id }) => id === selected);
      const choice = choices.find(({ pieceId }) => pieceId === selected);
      message = piece && choice ? `Confirma el movimiento a ${describePosition(piece, choice.to).toLowerCase()}.`
        : 'Elige una ficha iluminada en el tablero o en la lista.';
    }
    hud.render({
      state, mode, lastRoll, selected, message, human, pieces, items, itemMode, pending, durationMs,
      seat: busy?.seat ?? state.currentSeat,
      round: busy?.round ?? state.round,
      rolling: busy?.kind === 'roll',
    });
  }

  function schedule(atMs: number) {
    deadline = atMs + (currentPlayer(state).kind === 'bot' ? BOT_DECISION_MS : HUMAN_DECISION_MS);
  }

  function eventNotice(before: GameState, events: readonly DomainEvent[]): string {
    const color = COLOR_THEME[currentPlayer(before).color].name;
    const texts: string[] = [];
    for (const event of events) {
      if (event.type === 'DICE_ROLLED') {
        texts.push(`${color} saca ${event.value}${state.currentSeat !== before.currentSeat ? ' y pasa turno' : ''}.`);
      } else if (event.type === 'PIECE_CAPTURED') {
        const captured = before.players.flatMap(({ pieces }) => pieces).find(({ id }) => id === event.pieceId)!;
        texts.push(`Captura a ${COLOR_THEME[captured.owner].name}.`);
      } else if (event.type === 'ITEM_FOUND') {
        texts.push(`${color} consigue ${ITEM_LABEL[event.item].toLowerCase()}.`);
      } else if (event.type === 'ITEM_USED') {
        texts.push(`${color} usa ${ITEM_LABEL[event.action.item].toLowerCase()}.`);
      } else if (event.type === 'TILE_EFFECT' && event.effect !== 'box') {
        const label = EFFECT_LABEL[event.effect];
        texts.push(event.blocked === 'shield' ? `El escudo absorbió el efecto de ${label}.`
          : event.blocked === 'destination' ? `El destino de ${label} está ocupado.`
          : event.effect === 'trap' ? 'La trampa bloquea la ficha en el próximo turno.'
          : `Se activó ${label}.`);
      } else if (event.type === 'EXTRA_ROLL') {
        texts.push(`${color} vuelve a tirar.`);
      } else if (event.type === 'PIECE_MOVED' && event.cause === 'dice' && event.path.at(-1) === 'FINISH') {
        texts.push(`${color} lleva una ficha a la meta.`);
      }
    }
    return texts.join(' ') || `${color} mueve una ficha.`;
  }

  function dispatchAt(action: Action, atMs: number): boolean {
    if (mode !== 'playing' || busy) return false;
    const before = state;
    const result = applyAction(before, action);
    if (!result.ok) return false;
    state = result.state;
    clearSelection();
    notice = eventNotice(before, result.events);

    const roll = result.events.find((event) => event.type === 'DICE_ROLLED');
    const moves = result.events.filter((event) => event.type === 'PIECE_MOVED' || event.type === 'PIECE_CAPTURED');
    if (roll) {
      lastRoll = { value: roll.value, seat: roll.seat };
      busy = { until: scene.startRoll(roll.value, atMs), seat: before.currentSeat, round: before.round, kind: 'roll' };
    } else if (moves.length) {
      busy = { until: scene.animateMoves(moves, atMs), seat: before.currentSeat, round: before.round, kind: 'move' };
    } else {
      scene.settle(state, atMs);
      if (currentPlayer(state).kind === 'bot') schedule(atMs);
    }
    dirty = true;
    return true;
  }

  function dispatch(action: Action): boolean {
    const accepted = dispatchAt(action, clock.elapsedMs);
    if (dirty) refresh();
    return accepted;
  }

  function roll(): void {
    if (!canControl() || state.phase !== 'PRE_ROLL') return;
    dispatch({ type: 'ROLL', actor: state.currentSeat });
  }

  function select(id: PieceId): void {
    if (!canControl()) return;
    const available = itemMode
      ? availableItems().some((action) => action.item === 'SHIELD' && action.pieceId === id)
      : state.legalChoices.some(({ pieceId }) => pieceId === id);
    if (!available) return;
    selected = id;
    refresh();
  }

  function selectMine(index: number) {
    if (!itemMode || !availableItems().some((action) => action.item === 'MINE' && action.tileIndex === index)) return;
    mineTarget = index;
    refresh();
  }

  function mineChange() {
    if (hud.mineTargets.value === '') {
      mineTarget = null;
      refresh();
    } else {
      selectMine(Number(hud.mineTargets.value));
    }
  }

  function toggleItem() {
    if (!availableItems().length) return;
    const enabled = !itemMode;
    clearSelection();
    itemMode = enabled;
    refresh();
  }

  function confirm(): void {
    if (!canControl()) return;
    const action = pendingAction(availableItems());
    if (action) dispatch(action);
  }

  function startMatch() {
    if (mode !== 'menu') return;
    state = createGame(seedForMatch());
    mode = 'countdown';
    countdownUntil = clock.elapsedMs + COUNTDOWN_MS;
    durationMs = 0;
    lastRoll = null;
    notice = 'Con un 5 puedes sacar una ficha de casa.';
    clearSelection();
    scene.reset(state);
    hud.updateTime(null, 3);
    lastCounting = 3;
    refresh();
  }

  function returnToMenu() {
    if (mode !== 'results') return;
    mode = 'menu';
    notice = '';
    refresh();
  }

  function update(): void {
    const now = clock.elapsedMs;
    for (;;) {
      if (mode === 'countdown' && now >= countdownUntil) {
        mode = 'playing';
        startedAt = countdownUntil;
        schedule(startedAt);
        dirty = true;
      } else if (busy && now >= busy.until) {
        const atMs = busy.until;
        busy = null;
        scene.settle(state, atMs);
        if (state.winner) {
          mode = 'results';
          durationMs = atMs - startedAt;
        } else {
          schedule(atMs);
        }
        dirty = true;
      } else if (mode === 'playing' && !busy && now >= deadline) {
        const action = currentPlayer(state).kind === 'bot'
          ? chooseBotAction(state) : { type: 'TIMEOUT' as const, actor: state.currentSeat };
        if (!action || !dispatchAt(action, deadline)) throw new Error('El turno automático se quedó sin una acción válida.');
      } else {
        break;
      }
    }
    if (dirty) refresh();
    const seconds = canControl() ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
    const counting = mode === 'countdown' ? Math.ceil((countdownUntil - now) / 1000) : null;
    if (seconds !== lastSeconds || counting !== lastCounting) {
      hud.updateTime(seconds, counting);
      lastSeconds = seconds;
      lastCounting = counting;
    }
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
    if (!clicked || !canControl()) return;

    const hit = scene.pick(event.clientX, event.clientY);
    if (hit?.kind === 'piece') {
      const point = selectionDestination();
      const piece = state.players.flatMap(({ pieces }) => pieces).find(({ id }) => id === hit.id);
      if (point && piece && point === pointForProgress(piece, piece.progress) && !itemMode) confirm();
      else select(hit.id);
    } else if (hit?.kind === 'dice') {
      roll();
    } else if (hit?.kind === 'destination') {
      if (itemMode && hit.point.zone === 'common') selectMine(hit.point.index);
      else if (hit.point === selectionDestination()) confirm();
    }
  }

  function cancelPointer(): void {
    pointer = null;
  }

  const chooseSlot = hud.pieceButtons.map((_, index) => () => {
    const piece = currentPlayer(state).pieces[index];
    if (piece) select(piece.id);
  });
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  hud.pieceButtons.forEach((button, index) => button.addEventListener('click', chooseSlot[index]!, options));
  hud.roll.addEventListener('click', roll, options);
  hud.confirm.addEventListener('click', confirm, options);
  hud.itemToggle.addEventListener('click', toggleItem, options);
  hud.mineTargets.addEventListener('change', mineChange, options);
  hud.start.addEventListener('click', startMatch, options);
  hud.returnToMenu.addEventListener('click', returnToMenu, options);
  canvas.addEventListener('pointerdown', pointerDown, options);
  canvas.addEventListener('pointermove', pointerMove, options);
  canvas.addEventListener('pointerup', pointerUp, options);
  canvas.addEventListener('pointercancel', cancelPointer, options);
  refresh();

  return {
    roll, dispatch, update,
    get revision() { return state.revision; },
    snapshot() {
      return {
        game: structuredClone(state), selected, mode, durationMs,
        nextEventAt: mode === 'countdown' ? countdownUntil
          : mode === 'playing' ? busy?.until ?? deadline : null,
      };
    },
    dispose(): void {
      listeners.abort();
      hud.dispose();
    },
  };
}
