import { positionForProgress } from '../core/board';
import { pieceById, pointOf } from '../core/movement';
import type { GameState, Item, ItemAction } from '../core/types';
import { COLOR_THEME } from '../render/board-theme';

export const ITEM_LABEL: Record<Item, string> = {
  SHIELD: 'Escudo', MINE: 'Bomba portátil', DOUBLE_TURN: 'Doble turno', SWAP: 'Intercambio',
  PORTAL: 'Portal portátil', TRICK_DIE: 'Dado trucado', MAGNET: 'Imán', SABOTAGE: 'Sabotaje',
};

export const ITEM_PROMPT: Record<Item, string> = {
  SHIELD: 'Elige una ficha para protegerla hasta el final de tu próximo turno.',
  MINE: 'Elige una casilla iluminada para colocar la mina.',
  DOUBLE_TURN: 'Reserva una tirada extra. Un seis no añade otra.',
  SWAP: 'Elige tu ficha y la rival que intercambiarán sus posiciones.',
  PORTAL: 'Elige tu ficha y el destino a cuatro pasos, hacia delante o atrás.',
  TRICK_DIE: 'Tira dos dados y elige cuál usarás para mover.',
  MAGNET: 'Elige una ficha rival para hacerla retroceder dos pasos.',
  SABOTAGE: 'Elige al rival que perderá su objeto.',
};

export const ITEM_CONFIRM: Record<Item, string> = {
  SHIELD: 'Proteger ficha', MINE: 'Colocar mina', DOUBLE_TURN: 'Reservar extra', SWAP: 'Intercambiar',
  PORTAL: 'Cruzar portal', TRICK_DIE: 'Tirar dos dados', MAGNET: 'Atraer ficha', SABOTAGE: 'Sabotear',
};

export function itemTarget(state: GameState, action: ItemAction) {
  switch (action.item) {
    case 'MINE': return { key: String(action.tileIndex), label: 'Casilla ' + action.tileIndex };
    case 'PORTAL': {
      const piece = pieceById(state, action.pieceId);
      const point = positionForProgress(piece.owner, Number(piece.progress) + action.delta);
      const index = point.zone === 'common' ? point.index : '';
      const label = 'Ficha ' + (piece.slot + 1) + (action.delta > 0 ? ' (+4)' : ' (−4)') + ' → ' + index;
      return { key: piece.id + '/' + action.delta, label };
    }
    case 'MAGNET':
    case 'SWAP': {
      const target = pieceById(state, action.targetId);
      const own = action.item === 'SWAP' ? pieceById(state, action.pieceId) : null;
      const prefix = own ? 'Ficha ' + (own.slot + 1) + ' ↔ ' : '';
      const point = pointOf(target);
      const location = point?.zone === 'common' ? ' · ' + point.index : '';
      return { key: own ? own.id + '/' + target.id : target.id,
        label: prefix + COLOR_THEME[target.owner].name + ' ' + (target.slot + 1) + location };
    }
    case 'SABOTAGE': {
      const rival = state.players[action.targetSeat]!;
      return { key: String(rival.seat), label: COLOR_THEME[rival.color].name + ' · ' + ITEM_LABEL[rival.inventory!] };
    }
    default: return null;
  }
}
