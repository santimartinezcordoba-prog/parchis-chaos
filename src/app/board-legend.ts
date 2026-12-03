import { BOARD_COLORS, ROUTES } from '../core/board';
import { makeIconCanvas } from '../render/board-print';
import { COLOR_THEME, TILE_THEME } from '../render/board-theme';

export function fillBoardLegend(routes: HTMLElement, tiles: HTMLElement): void {
  routes.replaceChildren();
  tiles.replaceChildren();
  for (const color of BOARD_COLORS) {
    const theme = COLOR_THEME[color];
    const route = ROUTES[color];
    const entry = document.createElement('li');
    const name = document.createElement('span');
    const indices = document.createElement('span');
    name.textContent = theme.name;
    indices.className = 'route-indices';
    indices.textContent = `${route.start} → ${route.entry}`;
    indices.setAttribute('aria-label', `Salida ${route.start}, entrada ${route.entry}`);
    entry.append(makeIconCanvas(theme.symbol, theme.rail, '#fff1cb'), name, indices);
    routes.append(entry);
  }

  for (const theme of Object.values(TILE_THEME)) {
    const entry = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = theme.label;
    entry.append(makeIconCanvas(theme.icon, theme.color, '#2c1f3a'), label);
    tiles.append(entry);
  }
}
