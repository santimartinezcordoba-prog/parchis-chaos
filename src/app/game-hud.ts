import { positionForProgress } from '../core/board';
import type { Action, GameState, ItemAction, Piece, PieceId, Player, Progress } from '../core/types';
import { makeIconCanvas } from '../render/board-print';
import { COLOR_THEME } from '../render/board-theme';
import { ITEM_CONFIRM, ITEM_LABEL, ITEM_PROMPT, itemTarget } from './item-controls';
import { required } from './dom';
import { formatDuration } from './match-timing';

export type RollDisplay = Readonly<{ value: number; seat: number }>;
export type MatchMode = 'menu' | 'room' | 'countdown' | 'playing' | 'results';

export function describePosition(piece: Piece, progress: Progress): string {
  if (progress === 'HOME') return 'Casa';
  if (progress === 'FINISH') return 'Meta';
  const point = positionForProgress(piece.owner, progress);
  return point.zone === 'common' ? `Casilla ${point.index}`
    : point.zone === 'corridor' ? `Corredor ${point.step + 1}` : 'Meta';
}

export function createGameHud(viewer: HTMLElement, players: readonly Player[]) {
  const panel = required<HTMLElement>('.game-panel', viewer);
  const roll = required<HTMLButtonElement>('.roll-dice', panel);
  const confirm = required<HTMLButtonElement>('.confirm-move', panel);
  const actor = required<HTMLElement>('.turn-color', panel);
  const actorKind = required<HTMLElement>('.turn-kind', panel);
  const round = required<HTMLElement>('.round-value', panel);
  const timer = required<HTMLElement>('.turn-timer', panel);
  const face = required<HTMLElement>('.die-face', panel);
  const source = required<HTMLElement>('.die-source', panel);
  const message = required<HTMLElement>('.turn-message', panel);
  const inventory = required<HTMLElement>('.inventory-value', panel);
  const itemToggle = required<HTMLButtonElement>('.item-toggle', panel);
  const itemTargets = required<HTMLSelectElement>('.item-targets', panel);
  const diceRow = required<HTMLElement>('.dice-row', panel);
  const dieOptions = required<HTMLElement>('.die-options', panel);
  const dieButtons = Array.from(dieOptions.querySelectorAll('button'));
  const pieceButtons = Array.from(panel.querySelectorAll<HTMLButtonElement>('.piece-button'));
  const playerList = required('.player-progress', panel);
  const menu = required<HTMLElement>('.match-menu', viewer);
  const start = required<HTMLButtonElement>('.start-match', menu);
  const room = required<HTMLElement>('.match-room', viewer);
  start.disabled = false;
  const countdown = required<HTMLElement>('.match-countdown', viewer);
  const countdownValue = required<HTMLElement>('.countdown-value', countdown);
  const results = required<HTMLElement>('.match-results', viewer);
  const winner = required<HTMLElement>('.winner-name', results);
  const resultRound = required<HTMLElement>('.result-rounds', results);
  const resultCaptures = required<HTMLElement>('.result-captures', results);
  const resultItems = required<HTMLElement>('.result-items', results);
  const resultTime = required<HTMLElement>('.result-time', results);
  const returnToMenu = required<HTMLButtonElement>('.return-menu', results);
  const rows = players.map(({ color, kind }) => {
    const theme = COLOR_THEME[color];
    const row = document.createElement('li');
    const label = document.createElement('span');
    const number = document.createElement('span');
    label.textContent = theme.name;
    row.title = kind === 'human' ? `${theme.name}, tú` : `${theme.name}, bot`;
    number.className = 'finish-count';
    row.append(makeIconCanvas(theme.symbol, theme.rail, '#fff1cb'), label, number);
    playerList.append(row);
    return { color, row, number };
  });
  let mode: MatchMode | undefined;

  return {
    roll, confirm, itemToggle, itemTargets, dieButtons, pieceButtons, start, returnToMenu,
    updateTime(seconds: number | null, counting: number | null) {
      timer.textContent = seconds === null ? '—' : `${seconds} s`;
      if (counting !== null) countdownValue.textContent = String(counting);
    },
    render(view: {
      state: GameState;
      mode: MatchMode;
      seat: number;
      round: number;
      lastRoll: RollDisplay | null;
      rolling: boolean;
      human: boolean;
      itemMode: boolean;
      items: readonly ItemAction[];
      pieces: readonly PieceId[];
      selected: PieceId | null;
      pending: Action | null;
      message: string;
      durationMs: number;
      onlineSeat: number | null | undefined;
    }) {
      if (mode !== view.mode) {
        menu.hidden = view.mode !== 'menu';
        room.hidden = view.mode !== 'room';
        countdown.hidden = view.mode !== 'countdown';
        results.hidden = view.mode !== 'results';
        mode = view.mode;
        if (mode === 'results') returnToMenu.focus({ preventScroll: true });
        if (mode === 'menu') start.focus({ preventScroll: true });
      }
      const current = view.state.players[view.seat]!;
      const theme = COLOR_THEME[current.color];
      actor.textContent = theme.name;
      actor.style.setProperty('--seat-color', theme.color);
      const online = view.onlineSeat !== undefined;
      actorKind.textContent = current.kind === 'bot' ? 'Bot'
        : online && view.onlineSeat !== current.seat ? 'Rival' : 'Tú';
      round.textContent = String(view.round);
      face.textContent = view.rolling ? '…' : view.lastRoll ? String(view.lastRoll.value) : '—';
      source.textContent = view.lastRoll ? COLOR_THEME[view.state.players[view.lastRoll.seat]!.color].name : '';
      message.textContent = view.message;

      roll.disabled = !view.human || view.state.phase !== 'PRE_ROLL';
      confirm.disabled = !view.human || view.pending === null;
      const dice = view.state.dieOptions;
      dieOptions.hidden = !dice || view.mode !== 'playing';
      dieButtons.forEach((button, index) => {
        const value = dice?.[index];
        if (value) {
          const face = document.createElement('strong');
          face.textContent = String(value);
          button.replaceChildren('Dado ' + (index + 1), face);
          button.setAttribute('aria-label', 'Dado ' + (index + 1) + ' · ' + value);
        }
        button.disabled = !view.human || !dice;
      });
      diceRow.hidden = !dieOptions.hidden;
      confirm.textContent = view.itemMode && current.inventory ? ITEM_CONFIRM[current.inventory] : 'Mover ficha';
      inventory.title = current.inventory ? ITEM_PROMPT[current.inventory] : '';
      inventory.textContent = current.inventory ? ITEM_LABEL[current.inventory] : 'Vacío';
      itemToggle.disabled = !view.human || !view.items.length;
      itemToggle.textContent = view.itemMode ? 'Cancelar' : 'Usar';
      itemToggle.setAttribute('aria-pressed', String(view.itemMode));
      const targets = view.itemMode ? view.items.map((action) => itemTarget(view.state, action)).filter((v) => v !== null) : [];
      itemTargets.hidden = !targets.length;
      itemTargets.disabled = itemTargets.hidden || !view.human;
      if (!itemTargets.hidden) {
        const mine = current.inventory === 'MINE';
        itemTargets.setAttribute('aria-label', mine ? 'Casilla para la mina' : 'Objetivo de ' + ITEM_LABEL[current.inventory!]);
        itemTargets.replaceChildren(new Option(mine ? 'Elige una casilla' : 'Elige el objetivo', ''),
          ...targets.map(({ label, key }) => new Option(label, key)));
        itemTargets.value = view.pending?.type === 'USE_ITEM' ? itemTarget(view.state, view.pending)?.key ?? '' : '';
      }

      pieceButtons.forEach((button, index) => {
        const piece = current.pieces[index]!;
        const label = `Ficha ${piece.slot + 1}`;
        const position = describePosition(piece, piece.progress);
        const statuses = [piece.shieldExpiry !== null ? 'Escudo' : '', piece.trapExpiry !== null ? 'Trampa' : ''].filter(Boolean);
        required('strong', button).textContent = label;
        required('small', button).textContent = [position, ...statuses].join(' · ');
        button.setAttribute('aria-label', [label, position, ...statuses].join(', '));
        button.setAttribute('aria-pressed', String(piece.id === view.selected));
        button.disabled = !view.pieces.includes(piece.id);
      });

      for (const { color, row, number } of rows) {
        const player = view.state.players.find((candidate) => candidate.color === color);
        row.hidden = !player;
        if (!player) continue;
        number.textContent = `${player.pieces.filter(({ progress }) => progress === 'FINISH').length}/4`;
        row.toggleAttribute('data-current', view.seat === player.seat);
        row.querySelector('span')!.textContent = COLOR_THEME[color].name + (player.skipNext ? ' · Salta' : '');
        row.title = online ? COLOR_THEME[color].name : `${COLOR_THEME[color].name}, ${player.kind === 'human' ? 'tú' : 'bot'}`;
      }

      if (view.state.winner) {
        const winnerTheme = COLOR_THEME[view.state.winner];
        winner.textContent = `Gana ${winnerTheme.name}`;
        winner.style.setProperty('--seat-color', winnerTheme.color);
        resultRound.textContent = String(view.state.round);
        resultCaptures.textContent = String(view.state.stats.captures);
        resultItems.textContent = String(view.state.stats.itemsUsed);
        resultTime.textContent = formatDuration(view.durationMs);
      }
    },
    dispose() {
      playerList.replaceChildren();
    },
  };
}
