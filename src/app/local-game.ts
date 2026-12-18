import { positionForProgress, tileAt, type BoardPosition } from '../core/board';
import { chooseBotAction } from '../core/bots';
import { currentPlayer, pieceById, pointOf } from '../core/movement';
import { applyAction, createGame, legalActions } from '../core/rules';
import type { Action, DomainEvent, GameState, ItemAction, PieceCaptured, PieceId, PieceMoved, TileEffect } from '../core/types';
import type { RoomView } from '../net/client-controller';
import { intentFor, type RoomIntent } from '../net/protocol';
import type { BoardScene } from '../render/board-scene';
import { COLOR_THEME } from '../render/board-theme';
import { pointForProgress } from '../render/piece-mesh';
import { createGameHud, describePosition, type MatchMode, type RollDisplay } from './game-hud';
import { ITEM_LABEL, ITEM_PROMPT, itemTarget } from './item-controls';
import { BOT_DECISION_MS, COUNTDOWN_MS, HUMAN_DECISION_MS } from './match-timing';
import type { SceneClock } from './scene-clock';

const CLICK_DISTANCE_PX = 7;

const EFFECT_LABEL: Record<TileEffect, string> = {
  swap: 'el intercambio', chaos: 'el caos', steal: 'el robo', shield: 'el escudo',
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
  let targetKey = '';
  let itemMode = false;
  let lastRoll: RollDisplay | null = null;
  let online: { send(intent: RoomIntent): boolean; close(): void } | null = null;
  let roomView: RoomView | null = null;
  let busy: {
    until: number; seat: number; round: number; kind: 'roll' | 'move';
    afterRoll?: readonly (PieceMoved | PieceCaptured)[];
    keepDeadline?: boolean;
  } | null = null;
  let notice = 'Con un 5 puedes sacar una ficha de casa.';
  let pointer: { id: number; x: number; y: number } | null = null;
  let dirty = true;
  let lastSeconds: number | null = null;
  let lastCounting: number | null = null;
  const hud = createGameHud(viewer, state.players);

  function canControl(): boolean {
    if (mode !== 'playing' || busy !== null || state.phase === 'FINISHED') return false;
    return online ? Boolean(roomView?.connected && roomView.room?.status === 'active' && !roomView.pending && roomView.seat === state.currentSeat)
      : currentPlayer(state).kind === 'human';
  }

  function availableItems(): readonly ItemAction[] {
    return canControl() ? legalActions(state).filter((action) => action.type === 'USE_ITEM') : [];
  }

  function clearSelection() {
    selected = null;
    targetKey = '';
    itemMode = false;
  }

  function pendingAction(items: readonly ItemAction[]): Action | null {
    if (itemMode) {
      return items.find((action) => {
        if (action.item === 'SHIELD') return action.pieceId === selected;
        if (action.item === 'DOUBLE_TURN' || action.item === 'TRICK_DIE') return true;
        return itemTarget(state, action)?.key === targetKey;
      }) ?? null;
    }
    const choice = state.legalChoices.find(({ pieceId }) => pieceId === selected);
    return choice ? { type: 'MOVE', actor: state.currentSeat, pieceId: choice.pieceId } : null;
  }

  function selectionDestination(): BoardPosition | undefined {
    if (itemMode) return undefined;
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
        if ('pieceId' in action) pieces.push(action.pieceId);
        if ('targetId' in action && (action.item === 'MAGNET' || action.pieceId === selected)) pieces.push(action.targetId);
        const point = itemDestination(action);
        if (point) destinations.set(point, itemTarget(state, action)?.key === targetKey);
      }
    }
    scene.showChoices(pieces, selected, destinations);

    const pending = human ? pendingAction(items) : null;
    let message = notice;
    if (busy) message = busy.kind === 'roll' ? 'El dado está rodando.' : 'Las fichas están en movimiento.';
    else if (roomView?.pending) message = 'Esperando la confirmación de la sala.';
    else if (itemMode && player.inventory) message = ITEM_PROMPT[player.inventory];
    else if (state.phase === 'ROLL_CHOICE') message = human
      ? 'Elige un dado. Si se agota el tiempo se usa el primero.' : 'El jugador está eligiendo un dado.';
    else if (human && state.phase === 'SELECT_MOVE') {
      const piece = player.pieces.find(({ id }) => id === selected);
      const choice = choices.find(({ pieceId }) => pieceId === selected);
      message = piece && choice ? `Confirma el movimiento a ${describePosition(piece, choice.to).toLowerCase()}.`
        : 'Elige una ficha iluminada en el tablero o en la lista.';
    }
    hud.render({
      state, mode, lastRoll, selected, message, human, pieces, items, itemMode, pending, durationMs,
      onlineSeat: online ? roomView?.seat ?? null : undefined,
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
      } else if (event.type === 'GLOBAL_EVENT') {
        const target = event.targetSeat === null ? null : COLOR_THEME[state.players[event.targetSeat]!.color].name;
        const names = {
          BOMB_RAIN: 'Lluvia de bombas. Nuevas minas neutrales.',
          REVERSE_PORTALS: 'Los portales cambian de sentido.',
          GLOBAL_MOVE: 'Movimiento global de dos pasos.',
          STEAL_TURN: target ? target + ' pierde su próximo turno.' : 'Empate total. Nadie pierde turno.',
        };
        texts.push(names[event.event]);
      } else if (event.type === 'TURN_SKIPPED') {
        texts.push(COLOR_THEME[state.players[event.seat]!.color].name + ' se salta el turno.');
      } else if (event.type === 'TILE_EFFECT' && event.effect !== 'chaos') {
        if (event.effect === 'box' && !event.blocked) continue;
        const label = EFFECT_LABEL[event.effect];
        texts.push(event.blocked === 'unavailable' ? (event.effect === 'box' ? 'Inventario lleno.' : 'Sin objetivo para ' + label + '.')
          : event.blocked === 'shield' ? `El escudo absorbió el efecto de ${label}.`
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

  function present(before: GameState, next: GameState, events: readonly DomainEvent[], atMs: number) {
    state = next;
    clearSelection();
    notice = eventNotice(before, events);

    const roll = events.find((event) => event.type === 'DICE_ROLLED');
    const moves = events.filter((event) => event.type === 'PIECE_MOVED' || event.type === 'PIECE_CAPTURED');
    if (roll) {
      lastRoll = { value: roll.value, seat: roll.seat };
      busy = {
        until: scene.startRoll(roll.value, atMs), seat: before.currentSeat, round: before.round, kind: 'roll', afterRoll: moves,
      };
    } else if (moves.length) {
      busy = {
        until: scene.animateMoves(moves, atMs), seat: before.currentSeat, round: before.round, kind: 'move',
        keepDeadline: currentPlayer(before).kind === 'human' && events.some((event) => event.type === 'ITEM_USED'),
      };
    } else {
      scene.settle(state, atMs);
      if (!online && (currentPlayer(state).kind === 'bot' || before.phase !== next.phase)) schedule(atMs);
    }
    dirty = true;
  }

  function dispatchAt(action: Action, atMs: number): boolean {
    if (mode !== 'playing' || busy) return false;
    const before = state;
    const result = applyAction(before, action);
    if (!result.ok) return false;
    present(before, result.state, result.events, atMs);
    return true;
  }

  function dispatch(action: Action): boolean {
    if (online) {
      const intent = intentFor(action);
      return canControl() && action.actor === state.currentSeat && intent !== undefined && online.send(intent);
    }
    const accepted = dispatchAt(action, clock.elapsedMs);
    if (dirty) refresh();
    return accepted;
  }

  function enterOnline(access: NonNullable<typeof online>): boolean {
    if (mode !== 'menu') return false;
    online = access;
    mode = 'room';
    clearSelection();
    refresh();
    return true;
  }

  function receiveRoom(view: RoomView) {
    if (!online) return;
    roomView = view;
    const room = view.room;
    if (room?.started_at && room.status === 'finished') {
      durationMs = Date.parse(room.updated_at) - Date.parse(room.started_at);
    }
    if (room?.snapshot && (mode === 'room' || room.revision > state.revision)) {
      const next = room.snapshot;
      const now = clock.elapsedMs;
      if (busy) {
        scene.settle(state, now);
        busy = null;
      }
      if (mode === 'room' || room.revision !== state.revision + 1) {
        if (mode === 'room') startedAt = now;
        state = next;
        mode = next.winner ? 'results' : 'playing';
        lastRoll = room.last_roll ?? (next.dice === null ? null : { value: next.dice, seat: next.currentSeat });
        notice = room.revision ? 'Partida recuperada.' : 'Comparte tiradas y movimientos con la sala.';
        clearSelection();
        scene.reset(next);
        if (lastRoll) scene.showDiceFace(lastRoll.value);
      } else {
        present(state, next, room.events, now);
      }
    }
    refresh();
  }

  function leaveOnline() {
    if (!online) return;
    online.close();
    online = null;
    roomView = null;
    state = createGame(seedForMatch());
    mode = 'menu';
    busy = null;
    durationMs = 0;
    lastRoll = null;
    notice = 'Con un 5 puedes sacar una ficha de casa.';
    clearSelection();
    scene.reset(state);
    refresh();
  }

  function roll(): void {
    if (!canControl() || state.phase !== 'PRE_ROLL') return;
    dispatch({ type: 'ROLL', actor: state.currentSeat });
  }

  function itemDestination(action: ItemAction): BoardPosition | undefined {
    if (action.item === 'MINE') return tileAt(action.tileIndex);
    if (action.item === 'PORTAL' && action.pieceId === selected) {
      const own = pieceById(state, selected);
      return positionForProgress(own.owner, Number(own.progress) + action.delta);
    }
    return undefined;
  }

  function chooseItem(action: ItemAction | undefined) {
    selected = action && 'pieceId' in action ? action.pieceId : null;
    targetKey = action ? itemTarget(state, action)?.key ?? '' : '';
    refresh();
  }

  function select(id: PieceId): void {
    if (!canControl()) return;
    if (itemMode) {
      const items = availableItems();
      const point = pointOf(pieceById(state, id));
      const targeted = items.find((action) => ('targetId' in action && action.targetId === id
        && (action.item === 'MAGNET' || action.pieceId === selected))
        || (action.item === 'PORTAL' && point && itemDestination(action) === point));
      if (targeted) return chooseItem(targeted);
      if (!items.some((action) => 'pieceId' in action && action.pieceId === id)) return;
    } else if (!state.legalChoices.some(({ pieceId }) => pieceId === id)) return;
    selected = id;
    targetKey = '';
    refresh();
  }

  function targetChange() {
    chooseItem(availableItems().find((action) => itemTarget(state, action)?.key === hud.itemTargets.value));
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
    if (online) {
      leaveOnline();
      return;
    }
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
        if (busy.afterRoll?.length) {
          // A roll without a legal move can still end a round with a global movement.
          scene.showDiceFace(lastRoll!.value);
          busy = { kind: 'move', seat: busy.seat, round: busy.round, until: scene.animateMoves(busy.afterRoll, atMs) };
          dirty = true;
          continue;
        }
        const keepDeadline = busy.keepDeadline;
        busy = null;
        scene.settle(state, atMs);
        if (state.winner) {
          mode = 'results';
          if (!online) durationMs = atMs - startedAt;
        } else if (!online && !keepDeadline) {
          schedule(atMs);
        }
        dirty = true;
      } else if (!online && mode === 'playing' && !busy && now >= deadline) {
        const action = currentPlayer(state).kind === 'bot'
          ? chooseBotAction(state) : { type: 'TIMEOUT' as const, actor: state.currentSeat };
        if (!action || !dispatchAt(action, deadline)) throw new Error('El turno automático se quedó sin una acción válida.');
      } else {
        break;
      }
    }
    if (dirty) refresh();
    const remaining = Math.min(HUMAN_DECISION_MS, Math.max(0, deadline - now));
    let seconds = !online && canControl() ? Math.ceil(remaining / 1000) : null;
    const room = roomView?.room;
    if (roomView && room?.deadline_at && room.status === 'active' && !busy && currentPlayer(state).kind === 'human') {
      const ms = Date.parse(room.deadline_at) - Date.now() - roomView.serverOffset;
      seconds = Math.ceil(Math.min(HUMAN_DECISION_MS, Math.max(0, ms)) / 1000);
    }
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
      if (itemMode) {
        const target = availableItems().find((action) => itemDestination(action) === hit.point);
        if (target) chooseItem(target);
      } else if (hit.point === selectionDestination()) confirm();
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
  hud.itemTargets.addEventListener('change', targetChange, options);
  hud.dieButtons.forEach((button, index) => button.addEventListener('click', () => {
    if (canControl() && state.phase === 'ROLL_CHOICE') {
      dispatch({ type: 'CHOOSE_DIE', actor: state.currentSeat, index: index === 0 ? 0 : 1 });
    }
  }, options));
  hud.start.addEventListener('click', startMatch, options);
  hud.returnToMenu.addEventListener('click', returnToMenu, options);
  canvas.addEventListener('pointerdown', pointerDown, options);
  canvas.addEventListener('pointermove', pointerMove, options);
  canvas.addEventListener('pointerup', pointerUp, options);
  canvas.addEventListener('pointercancel', cancelPointer, options);
  refresh();

  return {
    roll, dispatch, update, enterOnline, receiveRoom, leaveOnline,
    get revision() { return state.revision; },
    snapshot() {
      return {
        game: structuredClone(state), selected, mode, durationMs,
        nextEventAt: mode === 'countdown' ? countdownUntil
          : mode === 'playing' ? busy?.until ?? (online ? null : deadline) : null,
        room: roomView?.room ? {
          code: roomView.room.code, seat: roomView.seat, members: roomView.members.length,
          epoch: roomView.room.epoch, deadline: roomView.room.deadline_at, resultSaved: roomView.resultSaved,
          host: roomView.host, connected: roomView.connected, pending: roomView.pending,
        } : null,
      };
    },
    dispose(): void {
      online?.close();
      listeners.abort();
      hud.dispose();
    },
  };
}
