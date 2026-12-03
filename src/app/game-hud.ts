import { positionForProgress } from '../core/board';
import type { GameState, MoveChoice, Piece, PieceId, Player, Progress } from '../core/types';
import { makeIconCanvas } from '../render/board-print';
import { COLOR_THEME } from '../render/board-theme';
import { required } from './dom';

export type RollDisplay = Readonly<{ value: number; seat: number }>;

export function describePosition(piece: Piece, progress: Progress): string {
  if (progress === 'HOME') return 'Casa';
  if (progress === 'FINISH') return 'Meta';
  const point = positionForProgress(piece.owner, progress);
  return point.zone === 'common' ? `Casilla ${point.index}`
    : point.zone === 'corridor' ? `Corredor ${point.step + 1}` : 'Meta';
}

export function createGameHud(panel: HTMLElement, players: readonly Player[]) {
  const roll = required<HTMLButtonElement>('.roll-dice', panel);
  const move = required<HTMLButtonElement>('.confirm-move', panel);
  const actor = required<HTMLElement>('.turn-color', panel);
  const round = required<HTMLElement>('.round-value', panel);
  const face = required<HTMLElement>('.die-face', panel);
  const source = required<HTMLElement>('.die-source', panel);
  const message = required<HTMLElement>('.turn-message', panel);
  const pieceButtons = Array.from(panel.querySelectorAll<HTMLButtonElement>('.piece-button'));
  const playerList = required('.player-progress', panel);
  const rows = players.map(({ color }) => {
    const theme = COLOR_THEME[color];
    const row = document.createElement('li');
    const label = document.createElement('span');
    const number = document.createElement('span');
    label.textContent = theme.name;
    number.className = 'finish-count';
    row.append(makeIconCanvas(theme.symbol, theme.rail, '#fff1cb'), label, number);
    playerList.append(row);
    return { row, number };
  });

  return {
    roll,
    move,
    pieceButtons,
    render(view: {
      state: GameState;
      seat: number;
      round: number;
      lastRoll: RollDisplay | null;
      busy: boolean;
      choices: readonly MoveChoice[];
      selected: PieceId | null;
      message: string;
    }) {
      const current = view.state.players[view.seat]!;
      const theme = COLOR_THEME[current.color];
      actor.textContent = theme.name;
      actor.style.setProperty('--seat-color', theme.color);
      round.textContent = String(view.round);
      face.textContent = view.lastRoll ? String(view.lastRoll.value) : '—';
      source.textContent = view.lastRoll ? COLOR_THEME[view.state.players[view.lastRoll.seat]!.color].name : '';
      message.textContent = view.message;

      roll.disabled = view.busy || view.state.phase !== 'PRE_ROLL';
      move.disabled = view.busy || view.selected === null;
      const available = new Set(view.choices.map(({ pieceId }) => pieceId));
      pieceButtons.forEach((button, index) => {
        const piece = current.pieces[index]!;
        const label = `Ficha ${piece.slot + 1}`;
        const position = describePosition(piece, piece.progress);
        required('strong', button).textContent = label;
        required('small', button).textContent = position;
        button.setAttribute('aria-label', `${label}, ${position}`);
        button.setAttribute('aria-pressed', String(piece.id === view.selected));
        button.disabled = !available.has(piece.id);
      });

      view.state.players.forEach(({ pieces }, index) => {
        const { row, number } = rows[index]!;
        number.textContent = `${pieces.filter(({ progress }) => progress === 'FINISH').length}/4`;
        row.toggleAttribute('data-current', view.seat === index);
      });
    },
    dispose() {
      playerList.replaceChildren();
    },
  };
}
